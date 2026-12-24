// aux_config.js — Config as Code: snapshot / restore panel (P1.6).
//
// Auto-served at /aux_config.js.  Loaded AFTER /expand.js so it can wrap the
// existing Mind-extras entry point (window.mindExtras) instead of editing
// index.html.  Renders one card (#mind-extra-config) into #view-mind: snapshot
// file status + per-section drift pills, an Export button (writes
// ~/.hermes/dashboard/state-snapshot.json), Preview restore (dry-run plan table) and Apply
// restore (confirm()-gated — works in the WKWebView JS-dialog fix).
//
// Reuses global helpers when present (esc, animate, REDUCE, renderHub) — all
// typeof-guarded so a headless render harness (canned fixtures) never throws.
// cfgPlanRows(plan) is a PURE, DOM-free function returning an HTML string, so it
// is unit-testable in node.  Zero emoji (bespoke SVG only), 12-hour time — per
// CLAUDE.md design laws.

(function () {
  "use strict";

  // ---- self-hook: chain onto the existing Mind-extras entry point ----------
  var prev = (typeof window !== "undefined") ? window.mindExtras : undefined;
  if (typeof window !== "undefined") {
    window.mindExtras = async function () {
      if (typeof prev === "function") { try { await prev(); } catch (e) {} }
      try { await configPanel(); } catch (e) {}
    };
  }

  var CARD = "mind-extra-config";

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
  function shortId(x) {
    x = String(x == null ? "" : x);
    var i = x.lastIndexOf("/");
    return i >= 0 ? x.slice(i + 1) : x;
  }
  function shortVal(v) {
    if (v == null) return "∅";                       // ∅
    if (typeof v === "object") { try { return JSON.stringify(v); } catch (e) { return String(v); } }
    return String(v);
  }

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
    var d = doc(), a = d && d.activeElement;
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
    var d = doc(), a = d && d.activeElement;
    if (!a || !card || a === card || !card.contains(a)) return "";
    if (a.id) return "#" + a.id;
    return "h2[tabindex]";
  }
  var held = "";        // the control the owner was on, until a redraw has it back
  // before a button is switched off for its own request (that drops its focus)
  function hold() { held = focusKey(doc().getElementById(CARD)) || held; }
  function giveBack(card) {
    if (!held) return;
    var sel = held;
    held = "";
    refocus(card, sel);
  }

  // absolute 12-hour date/time, e.g. "Jul 5, 2:14 AM" (the year when not this one)
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function fmt12(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    var h = d.getHours(), m = d.getMinutes(), ap = h >= 12 ? "PM" : "AM";
    h = h % 12; if (h === 0) h = 12;
    return MON[d.getMonth()] + " " + d.getDate() +
      (d.getFullYear() !== new Date().getFullYear() ? ", " + d.getFullYear() : "") +
      ", " + h + ":" + (m < 10 ? "0" + m : m) + " " + ap;
  }
  function humanBytes(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + " B";
    return (n / 1024).toFixed(1) + " KB";
  }

  var ARCHIVE_SVG = '<svg class="ic cf-arch" viewBox="0 0 24 24" aria-hidden="true">' +
    '<rect x="3" y="7" width="18" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/>' +
    '<path d="M2.5 4.5h19v3.2h-19z" fill="none" ' +
    'stroke="currentColor" stroke-width="1.5"/>' +
    '<path d="M9.5 11.5h5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

  var DRIFT_LABEL = { layout: "Layout", settings: "Settings", models: "Models",
                      permissions: "Permissions", agent_config: "Agent config" };
  var DRIFT_ORDER = ["layout", "settings", "models", "permissions", "agent_config"];
  var DRIFT_TONE = { in_sync: "--muted", drifted: "--warn-ink", missing: "--muted", invalid: "--bad-ink" };
  var DRIFT_TEXT = { in_sync: "in sync", drifted: "drifted", missing: "no file", invalid: "invalid" };

  // ---- one-time CSS --------------------------------------------------------
  function injectCss() {
    var d = doc(); if (!d || d.getElementById("cfg-css")) return;
    var s = d.createElement("style");
    s.id = "cfg-css";
    s.textContent = [
      "#mind-extra-config .cf-arch{color:var(--muted);width:16px;height:16px;flex:0 0 auto}",
      // flex-wrap (V02): the path + "size · exported <time>" no longer fit one
      // line in the panel, and the card's overflow:hidden cut the time off
      ".cf-file{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;font-size:13px;line-height:20px;color:var(--ink);",
      "padding:0 0 12px;margin-bottom:12px;border-bottom:1px solid var(--hairline)}",
      ".cf-file code{font-family:var(--mono);font-size:12px;color:var(--ink);min-width:0;overflow-wrap:anywhere}",
      ".cf-file .cf-meta{font-size:12px;color:var(--muted);margin-left:auto;white-space:nowrap;font-variant-numeric:tabular-nums}",
      // a remark about the file is a caption line of its own under the row
      ".cf-file .cf-old{flex:1 0 100%;font-size:12px;line-height:16px;color:var(--muted)}",
      // drift: quiet text, one section per entry; only an abnormal word
      // (drifted / invalid) takes a colour, "in sync" stays muted
      ".cf-pills{display:flex;flex-wrap:wrap;gap:4px 20px;margin-bottom:4px}",
      ".cf-pill{font-size:12px;line-height:20px;font-weight:400;padding:0;border-radius:0;",
      "color:var(--ink);background:none;display:inline-flex;gap:8px;align-items:baseline}",
      ".cf-pill .cf-pt{font-weight:400;color:var(--pc)}",
      ".cf-band{font-size:13px;line-height:20px;font-weight:500;color:var(--ink);",
      "margin:24px 0 8px;display:flex;align-items:center;gap:8px}",
      ".cf-band .cf-rule{display:none}",
      ".cf-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
      // one filled primary per surface: Export snapshot (index.html's
      // button.primary). Apply restore, which appears under a preview, is
      // drawn as an ordinary button (it keeps class="primary" as markup)
      "#mind-extra-config #cf-apply{background:var(--field);color:var(--ink);border-color:var(--field-edge)}",
      "#mind-extra-config #cf-apply:hover{background:var(--chip);border-color:var(--field-edge);filter:none}",
      ".cf-note{flex:1;min-width:120px;min-height:32px;box-sizing:border-box;background:var(--field);border:1px solid var(--field-edge);",
      "border-radius:var(--radius-sm);padding:4px 12px;color:var(--ink);font-size:13px;font-family:inherit}",
      // 32px to the eye, 40px to the pointer (the border is outside the inset)
      "#mind-extra-config button{position:relative}#mind-extra-config button::after{content:\"\";position:absolute;inset:-5px 0}",
      ".cf-hint{font-size:12px;line-height:16px;color:var(--muted);margin:8px 0 0;max-width:72ch}",
      ".cf-wrote{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px}",
      ".cf-wrote .cf-nocopy{color:var(--bad-ink)}",
      ".cf-msg{font-size:12px;line-height:16px;margin-top:8px;min-height:0;max-width:72ch;overflow-wrap:anywhere}",
      ".cf-msg.ok{color:var(--ok-ink)}.cf-msg.bad{color:var(--bad-ink)}",
      ".cf-plan{width:100%;border-collapse:collapse;margin-top:8px;font-size:12px;line-height:16px}",
      ".cf-prow td{padding:8px 4px;border-bottom:1px solid var(--hairline);vertical-align:top}",
      ".cf-prow:last-child td{border-bottom:none}",
      ".cf-plabel{color:var(--ink);font-weight:500;white-space:nowrap;width:1%;padding-right:12px!important}",
      ".cf-pdetail{color:var(--muted);word-break:break-word}",
      ".cf-chg .cf-plabel{color:var(--warn-ink)}",
      ".cf-warn .cf-plabel{color:var(--muted)}.cf-warn .cf-pdetail{color:var(--muted)}",
      ".cf-from{color:var(--muted)}.cf-to{color:var(--ink)}",
      ".cf-loose .cf-plabel,.cf-loose .cf-to{color:var(--bad-ink)}",
      ".cf-loosetag{display:inline-block;box-sizing:border-box;min-height:20px;font-size:12px;font-weight:500;line-height:16px;color:var(--bad-ink);background:color-mix(in srgb,var(--bad) 12%,transparent);border-radius:var(--radius-xs);" +
      "padding:2px 8px;margin-left:8px;white-space:nowrap}",
      ".cf-empty{font-size:12px;line-height:16px;color:var(--muted);padding:8px 0;max-width:72ch}",
      ".cf-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}",
      ".cf-band+.cf-actions{margin-top:0}",
      ".cf-fail{display:flex;align-items:center;flex-wrap:wrap;gap:8px;font-size:13px;line-height:20px;color:var(--muted);padding:8px 0}",
      ".cf-applyrow:not(:has(#cf-apply:not([style*=\"none\"]))){display:none}",
      ".cf-chk{display:flex;align-items:center;gap:8px;font-size:12px;line-height:16px;color:var(--muted);margin-top:12px}",
      ".cf-skel{height:44px;border-radius:var(--radius-sm);margin:8px 0;",
      "background:linear-gradient(90deg,var(--glass-2),var(--glass),var(--glass-2));",
      "background-size:200% 100%;animation:cfsh 1.3s linear infinite}",
      "@keyframes cfsh{0%{background-position:200% 0}100%{background-position:-200% 0}}",
      "@media (prefers-reduced-motion:reduce){.cf-skel{animation:none}}",
    ].join("\n");
    (d.head || d.body || d.documentElement).appendChild(s);
  }

  // ---- card mount (redraws the one instance; `loading` = a placeholder) ----
  function mount(grid, bodyHtml, tinyText, loading) {
    var d = doc(); if (!d) return null;
    // the same node on every redraw: taking it out moved the page, and the
    // shell's re-homing of its replacement dropped the focus
    var old = d.getElementById(CARD), s = old || d.createElement("section");
    held = focusKey(old) || held;
    if (!old) { s.className = "card glass span2"; s.id = CARD; }
    s.innerHTML =
      "<h2>" + ARCHIVE_SVG + "Config as code" +
      '<span class="tiny" style="margin-left:auto">' + E(tinyText || "") + "</span></h2>" +
      '<div class="body">' + bodyHtml + "</div>";
    if (!old) grid.appendChild(s);
    if (!loading) giveBack(s);
    return s;
  }

  // ---- PURE plan renderer (DOM-free, harness-testable) ---------------------
  function planRow(label, detailHtml, changed) {
    return '<tr class="cf-prow' + (changed ? " cf-chg" : "") + '">' +
      '<td class="cf-plabel">' + E(label) + "</td>" +
      '<td class="cf-pdetail">' + detailHtml + "</td></tr>";
  }
  function warnRow(text) {
    return '<tr class="cf-prow cf-warn"><td class="cf-plabel">note</td>' +
      '<td class="cf-pdetail">' + E(text) + "</td></tr>";
  }
  function fromTo(a, b) {
    return '<span class="cf-from">' + E(shortVal(a)).slice(0, 160) + "</span> → " +
      '<span class="cf-to">' + E(shortVal(b)).slice(0, 160) + "</span>";
  }

  function tierName(t) {
    return t === "auto" ? "Auto" : t === "ask" ? "Ask" : t === "never" ? "Never" : String(t == null ? "" : t);
  }

  function cfgPlanRows(plan) {
    plan = plan || {};
    var rows = [], any = false;

    var L = plan.layout;
    if (L) {
      var bits = [];
      if (L.adds && L.adds.length) bits.push("+" + L.adds.length + " (" + L.adds.map(E).join(", ") + ")");
      if (L.removes && L.removes.length) bits.push("−" + L.removes.length + " (" + L.removes.map(E).join(", ") + ")");
      if (L.reordered) bits.push("reordered");
      if (L.changed) any = true;
      rows.push(planRow("Layout", E(bits.length ? bits.join(" · ") : (L.changed ? "changed" : "in sync")), !!L.changed));
      if (L.dropped_unknown && L.dropped_unknown.length)
        rows.push(warnRow("Unknown widgets dropped: " + L.dropped_unknown.join(", ")));
    }

    var S = plan.settings;
    if (S) {
      var ck = S.changed_keys || {}, keys = Object.keys(ck);
      if (keys.length) {
        any = true;
        keys.forEach(function (k) { rows.push(planRow("settings." + k, fromTo(ck[k].from, ck[k].to), true)); });
      } else {
        rows.push(planRow("Settings", "in sync", false));
      }
    }

    var M = plan.models;
    if (M) {
      var mbits = [], act = M.active || {};
      if (M.added && M.added.length) mbits.push("+" + M.added.length + " model" + (M.added.length === 1 ? "" : "s"));
      if (M.removed && M.removed.length) mbits.push("−" + M.removed.length);
      var actChanged = act.from !== act.to;
      if (actChanged) mbits.push("active " + shortId(act.from) + " → " + shortId(act.to) +
        (act.will_apply ? "" : " (roster only)"));
      var changedM = !!M.roster_changed || actChanged;
      if (changedM) any = true;
      rows.push(planRow("Models", E(mbits.length ? mbits.join(" · ") : "in sync"), changedM));
    }

    var P = plan.permissions;
    if (P) {
      if (P.changed) any = true;
      var prows = Array.isArray(P.rows) ? P.rows : null;
      if (prows && prows.length) {
        // E112: one row per class/pattern whose effective tier changes;
        // anything that gets LESS strict is flagged, loosened rows first.
        prows.forEach(function (r) {
          var lbl = (r.kind === "pattern" ? "pattern: " : "trust: ") + String(r.label || r.id || "");
          rows.push('<tr class="cf-prow cf-chg' + (r.loosened ? " cf-loose" : "") + '">' +
            '<td class="cf-plabel">' + E(lbl) + "</td>" +
            '<td class="cf-pdetail">' + fromTo(tierName(r.from), tierName(r.to)) +
            (r.loosened ? ' <span class="cf-loosetag">less strict</span>' : "") +
            "</td></tr>");
        });
      } else {
        rows.push(planRow("Permissions", E(P.changed ? "policy differs" : "in sync"), !!P.changed));
      }
      (Array.isArray(P.ignored) ? P.ignored : []).forEach(function (w) {
        rows.push(warnRow("Permissions: ignored " + w));
      });
      if (P.lands_untrusted)
        rows.push(warnRow("The restored policy lands untrusted: every Auto stays suspended " +
          "until you use Review & re-trust in Permissions & Trust. Entries the snapshot " +
          "does not name are kept."));
    }

    var A = plan.agent_config;
    if (A) {
      var ch = A.changes || {}, ak = Object.keys(ch);
      if (ak.length) {
        any = true;
        ak.forEach(function (k) { rows.push(planRow(k, fromTo(ch[k].from, ch[k].to), true)); });
      } else {
        rows.push(planRow("Agent config", "in sync", false));
      }
      var vm = (A.verify_only || {})["approvals.mode"];
      rows.push(warnRow("approvals.mode verified = " + shortVal(vm) + " (never written)"));
    }

    if (!rows.length || !any)
      return '<div class="cf-empty">Snapshot matches live state — nothing to restore.</div>' +
        (rows.length ? '<table class="cf-plan">' + rows.join("") + "</table>" : "");
    return '<table class="cf-plan">' + rows.join("") + "</table>";
  }

  // ---- net -----------------------------------------------------------------
  async function getJSON(url) {
    var r = await fetch(url, { cache: "no-store" });
    return await r.json();
  }
  async function postJSON(url, body) {
    var r = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    try { return await r.json(); } catch (e) { return { ok: false, error: NO_ANSWER }; }
  }
  var NO_ANSWER = "The dashboard did not answer";

  // ---- entry point ---------------------------------------------------------
  var _lastPlan = null, _lastApplyActive = false;
  var _note = "";       // the typed note, across a redraw; an Export takes it

  // `said` (after an Export or a Restore) puts that action's own message back
  // on the redrawn card, which otherwise wiped it as it appeared
  async function configPanel(said) {
    var d = doc(); if (!d) return;
    var grid = d.getElementById("view-mind");
    if (!grid) return;
    injectCss();
    if (typeof said !== "function") {
      said = null;
      mount(grid, '<div class="cf-skel"></div><div class="cf-skel"></div><div class="cf-skel"></div>', "", true);
    }

    var data;
    try { data = await getJSON("/api/config/snapshot"); }
    catch (e) { renderError(grid); return; }
    if (!data || data.ok === false) { renderError(grid); return; }
    renderData(grid, data);
    if (said) said(d.getElementById(CARD));
  }

  function renderError(grid) {
    var s = mount(grid,
      '<div class="cf-fail" role="status">Could not load the config snapshot' +
      '<button type="button" class="ghost" id="cf-retry">Retry</button></div>', "");
    if (!s) return;
    var b = s.querySelector("#cf-retry");
    if (b) b.addEventListener("click", function () { configPanel().catch(function () {}); });
  }

  function renderData(grid, data) {
    _lastPlan = null;
    var file = data.file || {}, drift = data.drift || {};
    var html = "";

    // status line
    if (file.exists) {
      html += '<div class="cf-file"><code>' + E(file.path || "~/.hermes/dashboard/state-snapshot.json") +
        "</code>" + (file.valid === false ? ' <span style="color:var(--bad-ink)">invalid</span>' : "") +
        '<span class="cf-meta">' + humanBytes(file.bytes) +
        (file.exported_at ? " · exported " + E(fmt12(file.exported_at)) : "") + "</span>" +
        (file.legacy ? '<span class="cf-old">The old location: the next export goes to ~/.hermes/dashboard</span>' : "") +
        "</div>";
    } else {
      html += '<div class="cf-file">' +
        "<span>No snapshot yet — Export writes <code>~/.hermes/dashboard/state-snapshot.json</code> so your layout, " +
        "watchlists, model roster and permission policy can be restored later.</span></div>";
    }

    // drift pills
    html += '<div class="cf-pills">';
    DRIFT_ORDER.forEach(function (k) {
      var st = drift[k] || "missing", tone = DRIFT_TONE[st] || "--muted";
      html += '<span class="cf-pill" style="--pc:var(' + tone + ')">' + E(DRIFT_LABEL[k] || k) +
        '<span class="cf-pt">' + E(DRIFT_TEXT[st] || st) + "</span></span>";
    });
    html += "</div>";

    // two labelled groups: Export (the note and its one action), then Restore
    // (the preview, its plan and the commit under it)
    html += '<div class="cf-band">Export<span class="cf-rule"></span></div>' +
      '<div class="cf-row"><input class="cf-note" id="cf-note" maxlength="200" ' +
      'placeholder="Note (optional)" value="' + E(_note) + '"/></div>' +
      '<div class="cf-actions"><button class="primary" id="cf-export">Export snapshot</button></div>' +
      '<div class="cf-msg" id="cf-exmsg"></div>';

    // Apply stays hidden until a preview finds a change
    html += '<div class="cf-band">Restore<span class="cf-rule"></span></div>' +
      '<div class="cf-actions"><button id="cf-preview"' +
      (file.exists ? "" : " disabled") + ">Preview restore</button></div>" +
      '<div id="cf-plan"></div>' +
      '<label class="cf-chk" id="cf-chk-wrap" style="display:none">' +
      '<input type="checkbox" id="cf-active"/> Also switch active model</label>' +
      '<div class="cf-actions cf-applyrow"><button class="primary" id="cf-apply" style="display:none">Apply restore</button></div>' +
      '<div class="cf-msg" id="cf-rmsg"></div>';

    var s = mount(grid, html, snapshotTiny(drift));
    if (!s) return;
    wire(s, data);
    each(s.querySelectorAll(".cf-pill"), function (p, i) { pulse(p, i); });
  }

  function snapshotTiny(drift) {
    var syn = 0, tot = 0;
    DRIFT_ORDER.forEach(function (k) { tot++; if (drift[k] === "in_sync") syn++; });
    return syn + "/" + tot + " in sync";
  }

  // one line under the action it is about; a refusal is announced
  function say(el, cls, text) {
    if (!el) return;
    el.className = "cf-msg" + (cls ? " " + cls : "");
    el.setAttribute("role", cls === "bad" ? "alert" : "status");
    el.textContent = text;
  }
  function failed(res, fallback) {
    var t = plain(res && res.error);
    if (t === "not available") t = "the dashboard hit an error";
    return t === NO_ANSWER ? t : fallback + (t ? ": " + t : ".");
  }
  function sayWrote(card, res) {
    var el = card && card.querySelector("#cf-exmsg");
    if (!el) return;
    say(el, "ok cf-wrote", "");
    el.innerHTML = "<span>Wrote " + E(res.path) + " (" + humanBytes(res.bytes) + ")</span>" +
      '<button type="button" class="ghost" id="cf-copy">Copy path</button>';
    var btn = el.querySelector("#cf-copy");
    btn.addEventListener("click", function () {
      copyText(res.path).then(function (ok) {
        var no = el.querySelector(".cf-nocopy");
        if (no) no.parentNode.removeChild(no);
        if (!ok) {
          no = doc().createElement("span");
          no.className = "cf-nocopy";
          no.textContent = "Could not reach the clipboard";
          el.appendChild(no);
          return;
        }
        btn.textContent = "Copied";
        setTimeout(function () { btn.textContent = "Copy path"; }, 4000);
      });
    });
  }

  function pulse(el, i) {
    if (RM() || typeof animate !== "function") return;
    try { animate(el, { transform: ["scale(.9)", "scale(1)"] }, { duration: 0.3, delay: i * 0.03, easing: "ease-out" }); }
    catch (e) {}
  }

  // ---- interactivity -------------------------------------------------------
  function wire(card, data) {
    var d = doc(); if (!d) return;
    var exBtn = card.querySelector("#cf-export");
    var exMsg = card.querySelector("#cf-exmsg");
    var noteIn = card.querySelector("#cf-note");
    if (noteIn) noteIn.oninput = function () { _note = noteIn.value; };
    if (exBtn) exBtn.addEventListener("click", async function () {
      hold();
      exBtn.disabled = true;
      say(exMsg, "", "Exporting…");
      var note = (noteIn || {}).value || "";
      var res;
      try { res = await postJSON("/api/config/export", { note: note }); }
      catch (e) { res = { ok: false, error: NO_ANSWER }; }
      exBtn.disabled = false;
      giveBack(card);
      if (!res || res.ok === false) { say(exMsg, "bad", failed(res, "Not exported")); return; }
      if (_note === note) _note = "";
      sayWrote(card, res);
      configPanel(function (c) { sayWrote(c, res); }).catch(function () {});   // refresh drift
    });

    var pvBtn = card.querySelector("#cf-preview");
    var applyBtn = card.querySelector("#cf-apply");
    var chkWrap = card.querySelector("#cf-chk-wrap");
    var activeChk = card.querySelector("#cf-active");
    var planBox = card.querySelector("#cf-plan");
    var rMsg = card.querySelector("#cf-rmsg");

    if (pvBtn) pvBtn.addEventListener("click", async function () {
      hold();
      pvBtn.disabled = true;
      say(rMsg, "", "");
      // the old plan is leaving the screen: its commit, and a tick made
      // against it, leave too and return only with a fresh plan
      _lastPlan = null;
      if (applyBtn) applyBtn.style.display = "none";
      if (chkWrap) chkWrap.style.display = "none";
      if (activeChk) activeChk.checked = false;
      if (planBox) planBox.innerHTML = '<div class="cf-skel"></div>';
      var res;
      try { res = await postJSON("/api/config/import", { dry_run: true }); }
      catch (e) { res = { ok: false, error: NO_ANSWER }; }
      pvBtn.disabled = false;
      giveBack(card);
      if (!res || res.ok === false) {
        if (planBox) planBox.innerHTML = "";
        say(rMsg, "bad", failed(res, "Could not preview the restore"));
        return;
      }
      _lastPlan = res.plan || {};
      if (planBox) planBox.innerHTML = cfgPlanRows(_lastPlan);
      var pm = (_lastPlan.models && _lastPlan.models.active) || {};
      var canSwitch = pm.from !== pm.to;
      var downloaded = pm.downloaded !== false;
      if (chkWrap) chkWrap.style.display = canSwitch ? "flex" : "none";
      if (activeChk) {
        activeChk.disabled = !downloaded;
        if (!downloaded && chkWrap) chkWrap.title = "Target model isn’t downloaded";
      }
      var hasChange = planHasChange(_lastPlan);
      if (applyBtn) applyBtn.style.display = hasChange ? "" : "none";
      staggerRows(planBox);
    });

    if (applyBtn) applyBtn.addEventListener("click", async function () {
      var when = (data.file && data.file.exported_at) ? fmt12(data.file.exported_at) : "the snapshot";
      if (typeof confirm === "function" &&
          !confirm("Restore snapshot from " + when + "? A pre-restore backup will be kept.")) return;
      hold();
      applyBtn.disabled = true;
      say(rMsg, "", "Applying…");
      var body = { dry_run: false };
      if (activeChk && activeChk.checked && !activeChk.disabled) body.apply_active_model = true;
      var res;
      try { res = await postJSON("/api/config/import", body); }
      catch (e) { res = { ok: false, error: NO_ANSWER }; }
      // C25: the server refuses when the promised pre-restore backup could
      // not be written. Say why, and restore only on an explicit second yes.
      if (res && res.ok === false && res.backup_failed === true) {
        if (rMsg) { rMsg.className = "cf-msg bad"; rMsg.textContent = res.error || "Could not write the pre-restore backup."; }
        if (typeof confirm === "function" &&
            confirm((res.error || "Could not write the pre-restore backup.") +
                    "\n\nRestore anyway, with NO backup of the current state?")) {
          body.force = true;
          if (rMsg) { rMsg.className = "cf-msg"; rMsg.textContent = "Applying without a backup…"; }
          try { res = await postJSON("/api/config/import", body); }
          catch (e) { res = { ok: false, error: NO_ANSWER }; }
        }
      }
      applyBtn.disabled = false;
      giveBack(card);
      if (!res || res.ok === false) { say(rMsg, "bad", failed(res, "Not restored")); return; }
      say(rMsg, "ok", applySummary(res));
      if (typeof renderHub === "function") { try { renderHub(); } catch (e) {} }
      if (typeof loadModels === "function") { try { loadModels(); } catch (e) {} }
      setTimeout(function () {
        configPanel(function (c) { say(c && c.querySelector("#cf-rmsg"), "ok", applySummary(res)); })
          .catch(function () {});
      }, 700);
    });
  }

  function planHasChange(plan) {
    if (!plan) return false;
    if (plan.layout && plan.layout.changed) return true;
    if (plan.settings && Object.keys(plan.settings.changed_keys || {}).length) return true;
    if (plan.models && (plan.models.roster_changed ||
        (plan.models.active && plan.models.active.from !== plan.models.active.to))) return true;
    if (plan.permissions && plan.permissions.changed) return true;
    if (plan.agent_config && Object.keys(plan.agent_config.changes || {}).length) return true;
    return false;
  }

  function applySummary(res) {
    var a = res.applied || {}, parts = [];
    if (a.layout) parts.push("layout");
    if (a.settings && a.settings.length) parts.push("settings (" + a.settings.join(", ") + ")");
    if (a.models) parts.push("models");
    if (a.active_model && a.active_model !== "skipped") parts.push("active: " + a.active_model);
    if (a.agent_config && a.agent_config.length) parts.push("agent config");
    // that they landed untrusted is the server's own warning, below
    if (a.permissions === true) parts.push("permissions");
    var msg = parts.length ? "Restored " + parts.join(" · ") + "." : "Nothing to restore.";
    if (res.warnings && res.warnings.length) msg += " (" + res.warnings.join("; ") + ")";
    if (res.backup) msg += " Backup: " + res.backup;
    return msg;
  }

  function staggerRows(box) {
    if (!box || RM() || typeof animate !== "function") return;
    each(box.querySelectorAll(".cf-prow"), function (r, i) {
      try { animate(r, { opacity: [0, 1], transform: ["translateY(6px)", "translateY(0)"] },
        { duration: 0.24, delay: i * 0.03, easing: "ease-out" }); } catch (e) {}
    });
  }

  // the app's clipboard bridge first, then the async clipboard API: resolves
  // true only when the text really went
  function copyText(t) {
    try {
      var h = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.hermesClipWrite;
      if (h) { h.postMessage({ action: "write", text: String(t) }); return Promise.resolve(true); }
    } catch (e) {}
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(t).then(function () { return true; }, function () { return false; });
      }
    } catch (e) {}
    return Promise.resolve(false);
  }

  // ---- expose for the headless render harness / manual invocation ----------
  if (typeof window !== "undefined") { window.configPanel = configPanel; window.cfgPlanRows = cfgPlanRows; }
  if (typeof globalThis !== "undefined") { globalThis.configPanel = configPanel; globalThis.cfgPlanRows = cfgPlanRows; }
})();
