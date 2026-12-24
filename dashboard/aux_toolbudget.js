// aux_toolbudget.js — "Long tool results": Settings › Models, second of the
// three joined rows of "How it runs".
//
// "Tools it can use" is the FIXED prefix every fresh conversation pays; this is
// the VARIABLE cost of each tool call for the rest of the conversation. Every
// result is appended to the transcript verbatim, so one read of a build log can
// spend a quarter of the window in a single turn — and every later turn in that
// conversation re-prefills it.
//
// THE ROW: one sentence and the four sizes; a pick saves at once. Whatever
// changes what the row means is said in the row: shortening switched off, the
// plugin not installed, a state nobody could read, a restart still owed, an
// installed copy that is out of date. THE FOLD, behind the chevron: what each
// size is worth, the two switches, what was saved today, and how it works.
//
// PLACEMENT and the row's own markup: as in aux_promptbudget.js. A card in
// #sec-models, never in #view-mind.
//
// Design laws (CLAUDE.md): zero emoji, 12-hour clock, esc() on every
// interpolation, tabular numerals on every number, explicit
// transition-property, >=40px targets, colours only through tokens all four
// palette blocks re-declare.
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

  var CARD_ID = "mind-extra-toolbudget";
  var PANEL_ID = "sec-models";
  var SEL = "#" + CARD_ID;

  var S = {
    data: null,
    loaded: false,
    failed: "",         // why the last read failed: Retry, and the next mount asks again
    busy: false,
    saving: null,       // the size a save in flight is for: its segment shows it
    open: false,        // the fold: closed again each time the page is left
    err: "",            // the last SAVE failed — only send() sets or clears it
    errAt: "",          // what that save was for: the reason is drawn under it
    errPre: "",         // "Not saved: " in front of a reason the server gave
    loadErr: "",        // the last READ failed — only load() sets or clears it
    note: "",
    restart: false      // "restart the agent backend too" checkbox
  };
  var NAME = "Long tool results";
  var FOLD_ID = "toolbudget-fold";   // not "mind-extra-…": expand.js clears those away

  // ---- pure helpers (exported for the headless harness) --------------------
  function num(n) {
    var v = Number(n);
    if (!isFinite(v)) return "—";
    return v.toLocaleString ? v.toLocaleString("en-US") : String(v);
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

  // 24000 -> "24k". Tool budgets are quoted in round thousands everywhere
  // (the four choices, the config key, the docs), so the short form is the
  // honest one and the exact number rides in the token line beneath it.
  function kchars(n) {
    var v = Number(n);
    if (!isFinite(v)) return "—";
    if (v < 1000) return String(Math.round(v));
    var k = v / 1000;
    return (k >= 10 ? Math.round(k) : Math.round(k * 10) / 10) + "k";
  }

  function pct(n) {
    var v = Number(n);
    if (!isFinite(v)) return "—";
    return (Math.round(v * 10) / 10) + "%";
  }

  function bytes(n) {
    var v = Number(n);
    if (!isFinite(v) || v <= 0) return "";
    if (v < 1024) return v + " B";
    if (v < 1024 * 1024) return (Math.round(v / 102.4) / 10) + " KB";
    return (Math.round(v / (1024 * 104.8576)) / 10) + " MB";
  }

  // The one sentence the card exists to say. PURE — the harness drives every
  // branch without a DOM.
  //
  // THE EMPTY-LOG CLAIM. "Nothing was shortened today" was asserted
  // from an empty log whatever had emptied it — a plugin that never loaded, a
  // log the agent could not write, a file someone deleted — and the card's
  // other "is it live" signal is `restart_required`, which goes false on ANY
  // restart of the service, not on this plugin loading. So the reassuring
  // sentence is now spoken ONLY with positive evidence: `observed` is the
  // server's "a truncation was logged at or after the moment we enabled it".
  // With no evidence the card says what it actually knows.
  function savingsLine(data) {
    var st = (data && data.stats) || {};
    var t = st.today || {};
    var calls = Number(t.calls) || 0;
    if (!calls) {
      if (data && data.settings && data.settings.enabled === false) {
        return "Shortening is off, so results are not measured.";
      }
      if (!(data && data.observed)) {
        return "No shortened result is recorded yet, so it cannot be confirmed "
             + "that the plugin is running.";
      }
      return "Nothing was shortened today: every result was under the limit.";
    }
    var kept = Number(t.kept_chars) || 0;
    var orig = Number(t.orig_chars) || 0;
    var toks = Number(t.est_tokens_saved) || 0;
    var out = "Kept " + kchars(kept) + " of " + kchars(orig) + " chars across "
            + num(calls) + " tool call" + (calls === 1 ? "" : "s")
            + " today — about " + num(toks) + " tokens that never entered a "
            + "conversation.";
    var spills = Number(t.spills) || 0;
    if (spills > 0) {
      var sz = bytes(st.spill_bytes);
      out += " " + num(spills) + " full output" + (spills === 1 ? "" : "s")
           + " saved on disk" + (sz ? " (" + sz + ")" : "") + ", still readable "
           + "in full.";
    }
    return out;
  }

  // Which state the card is in. PURE.
  //
  // "unknown" is a real state, not a rounding of "off": when the config editor
  // could not be loaded the server sends enabled_in_config === null, and
  // offering an Install button over a state nobody has read would write to the
  // owner's Hermes config on a guess.
  function phase(data) {
    if (!data || data.ok === false) return "error";
    if (data.helper_error || data.enabled_in_config === null ||
        data.enabled_in_config === undefined) return "unknown";
    if (!data.installed || !data.enabled_in_config) return "setup";
    if (data.restart_required) return "pending";
    return "live";
  }

  // The copied-plugin-is-older-than-the-repo case. `install.linked` (a symlink
  // back into the checkout) can never go stale; a fallback COPY can, and then
  // the agent runs last release's plugin while this card describes this one.
  function staleHTML(data) {
    var inst = (data && data.install) || {};
    if (!inst.stale) return "";
    return '<p class="tbwarn">The installed copy of the plugin is older than ' +
      "the one in this version of Hermes Assistant. It was copied rather than " +
      "linked, so an update did not reach it — install it again to refresh " +
      "the copy.</p>";
  }

  // ---- styles --------------------------------------------------------------
  function CSS() {
    return "<style>" +
      SEL + " h2{margin:0}" +
      SEL + " .tblede{margin:12px 0 0;font-size:13px;line-height:20px;" +
        "color:var(--muted);text-wrap:pretty;max-width:72ch}" +
      // what each size is worth
      SEL + " table.tbt{border-collapse:collapse;width:100%;margin:12px 0 0;font-size:12px;line-height:16px;" +
        "font-variant-numeric:tabular-nums}" +
      SEL + " .tbt th{font-weight:500;color:var(--muted);vertical-align:bottom}" +
      SEL + " .tbt :is(th,td){text-align:right;padding:8px 0 8px 16px}" +
      SEL + " .tbt :is(th,td):first-child{text-align:left;padding-left:0}" +
      SEL + " .tbt td{color:var(--ink);border-top:1px solid var(--hairline)}" +
      SEL + " .tbt b{font-size:13px;font-weight:500}" +
      SEL + " .tbt i{font-style:normal;color:var(--muted)}" +
      // rows of controls
      SEL + " .tbrow{display:flex;align-items:center;justify-content:space-between;" +
        "gap:16px;padding:12px 0;min-height:40px;box-sizing:border-box;" +
        "border-top:1px solid var(--hairline)}" +
      SEL + " .tbrow .tbl{min-width:0}" +
      SEL + " .tbrow .tbl b{display:block;font-size:13px;line-height:20px;font-weight:500;color:var(--ink)}" +
      SEL + " .tbrow .tbl span{display:block;font-size:12px;line-height:16px;" +
        "color:var(--muted);text-wrap:pretty;overflow-wrap:anywhere;max-width:72ch}" +
      // switch — the shell's own look, rebuilt locally so this file has no
      // dependency on a class another module owns
      SEL + " .tbsw{position:relative;flex:0 0 auto;width:38px;height:22px;" +
        "border-radius:99px;border:0;cursor:pointer;" +
        "background:color-mix(in srgb,var(--ink) 20%,transparent);padding:0;" +
        "transition-property:background-color;transition-duration:150ms;" +
        "transition-timing-function:var(--ease-out)}" +
      SEL + " .tbsw::before{content:'';position:absolute;inset:-9px -2px}" +
      SEL + " .tbsw::after{content:'';position:absolute;top:2px;left:2px;width:18px;" +
        "height:18px;border-radius:50%;background:color-mix(in srgb,var(--ink) 72%,var(--glass));box-shadow:0 1px 3px -1px var(--cast);" +
        "transition-property:transform;transition-duration:150ms;" +
        "transition-timing-function:var(--ease-out)}" +
      ":root[data-theme=\"light\"] " + SEL + " .tbsw::after{background:#fff}" +
      "@media (prefers-color-scheme:light){:root:not([data-theme=\"dark\"]) " + SEL + " .tbsw::after{background:#fff}}" +
      // on = the accent, hovered or not (the shared button:hover fill is not
      // for a switch)
      SEL + " .tbsw:hover{background:color-mix(in srgb,var(--ink) 20%,transparent)}" +
      SEL + " .tbsw[aria-checked=\"true\"]{background:var(--iris)}" +
      ":root " + SEL + " .tbsw[aria-checked=\"true\"]::after{transform:translateX(16px);background:var(--iris-ink)}" +
      // savings + notices
      SEL + " .tbsave{margin:0;padding-top:12px;border-top:1px solid var(--hairline);" +
        "font-size:12px;line-height:16px;color:var(--ink);font-variant-numeric:tabular-nums;" +
        "text-wrap:pretty}" +
      SEL + " .tbtools{margin:4px 0 0;font-size:12px;line-height:16px;color:var(--muted);" +
        "font-variant-numeric:tabular-nums}" +
      SEL + " .tbwarn{margin:12px 0 0;max-width:72ch;font-size:12px;line-height:16px;color:var(--warn-ink);" +
        "text-wrap:pretty}" +
      SEL + " .set-row-text .tbwarn{margin:2px 0 0}" +
      SEL + " .tberr{margin:12px 0 0;font-size:12px;line-height:16px;color:var(--bad-ink);" +
        "text-wrap:pretty}" +
      SEL + " .tbok{margin:12px 0 0;max-width:72ch;font-size:12px;line-height:16px;color:var(--muted)}" +
      // what a change came to, under the switch it was made with
      SEL + " .tbrow+.tberr," + SEL + " .tbrow+.tbok{margin:0 0 12px}" +
      SEL + " label.tbrs{display:flex;align-items:center;gap:8px;margin:8px 0 0;font-size:12px;" +
        "color:var(--muted);cursor:pointer;min-height:32px}" +
      SEL + " label.tbrs input{margin:0}" +
      SEL + " .tbfoot{margin:16px 0 0;padding-top:12px;border-top:1px solid var(--hairline);" +
        "font-size:12px;line-height:16px;color:var(--muted);text-wrap:pretty}" +
      // the hairline spans the card, the words keep a reading measure
      SEL + " span.tbm{display:block;max-width:72ch}" +
      SEL + " .tbcode{font-family:var(--mono);overflow-wrap:anywhere;" +
        "padding:0 4px;border-radius:var(--radius-xs);background:var(--chip)}" +
      "</style>";
  }

  // ---- markup --------------------------------------------------------------
  function sw(act, on, label, disabled) {
    return '<button type="button" class="tbsw" role="switch" data-act="' + E(act) + '" ' +
      'aria-checked="' + (on ? "true" : "false") + '" aria-label="' + E(label) + '"' +
      (disabled ? " disabled" : "") + "></button>";
  }

  function row(title, sub, control) {
    return '<div class="tbrow"><div class="tbl"><b>' + E(title) + "</b>" +
      (sub ? "<span>" + E(sub) + "</span>" : "") + "</div>" + control + "</div>";
  }

  function btn(act, text, busy) {
    return '<button type="button" data-act="' + act + '"' + (busy ? ' aria-disabled="true"' : "") + ">" + E(text) + "</button>";
  }
  var RETRY = '<button type="button" class="ghost" data-act="retry">Retry</button>';

  // the four sizes, and the one that is set when it is none of them
  function sizes(d) {
    var s = d.settings || {}, max = Number(s.max_chars), out = (d.choices || []).slice();
    if (max > 0 && !out.some(function (c) { return Number(c.chars) === max; }))
      out.push({ chars: max, est_tokens: d.est_tokens, pct_window: d.pct_window });
    return out.sort(function (a, b) { return a.chars - b.chars; });
  }

  // The row's second line. A change that did not go through and a read that
  // failed come first; then what the last change came to; then what the row
  // means as things stand. PURE.
  function subHTML(state, d, ph) {
    var s = d.settings || {}, out = "";
    function line(text) { return '<div class="set-row-sub">' + E(text) + "</div>"; }
    if (state.err) out += '<div class="set-row-err" role="alert">' + E((state.errPre || "") + state.err) + "</div>";
    if (state.loadErr && state.loadErr !== state.err)
      out += '<div class="set-row-err quiet" role="alert">' + E(state.loadErr) + "</div>";
    if (state.busy && state.saving != null) out += '<div class="set-row-sub" role="status">Saving…</div>';
    else if (state.note && !ROWS[state.errAt]) out += '<div class="set-row-sub" role="status">' + E(state.note) + "</div>";
    if (ph === "unknown") {
      out += '<div class="set-row-err" role="alert">' + E("Whether this is switched on could not be read" +
        (d.helper_error ? ": " + reason({ error: d.helper_error }) : ".")) + "</div>";
    } else if (ph === "setup") {
      out += line(!d.installed ? "Not in use: it runs inside the agent, as a plugin that is not installed yet."
                               : "Not in use: the plugin is installed but not switched on in your Hermes config.");
    } else if (s.enabled === false) {
      out += line("Switched off, so every result goes into the conversation in full.");
    } else if (ph === "pending") {
      out += '<div class="tbwarn">Nothing is shortened until the agent service restarts.</div>';
    } else if (!out) {
      out = line(s.spill === false ? "Anything longer than this many characters is shortened. The full text is not kept."
        : "Anything longer than this many characters is shortened, and the full text is kept on this Mac for 7 days.");
    }
    if (((d.install || {}).stale)) out += '<div class="tbwarn">The installed plugin is older than this version of Hermes Assistant.</div>';
    return out;
  }

  function cardHTML(state) {
    state = state || {};
    var d = state.data, ONE = W.hermesSetOne;
    if (!d || d.ok === false) {         // nothing was ever read: say so and offer Retry
      var why = d ? reason(d) : state.failed;
      return CSS() + ONE.row({ name: NAME,
        sub: why ? '<div class="set-row-err quiet" role="alert">Could not load this setting: ' + E(why) + "</div>"
                 : '<div class="set-row-sub">Loading…</div>',
        act: why ? RETRY : "" });
    }

    var s = d.settings || {};
    var ph = phase(d);
    var on = s.enabled !== false;
    var lede =
      '<p class="tblede">A tool result goes into the conversation as the tool ' +
      "produced it, so one long log or large page can spend a quarter of the " +
      "context window in a single turn, and every later turn reads it again. " +
      "Over the limit, the start and the end are kept, the middle is replaced " +
      "by a note saying so, and the full output is written to disk where the " +
      "assistant can still read it.</p>";
    function card(act, seg, fold) {
      return CSS() + ONE.row({ name: NAME, sub: subHTML(state, d, ph), act: (state.loadErr ? RETRY : "") + act, seg: seg,
                               fold: FOLD_ID, open: state.open }) +
        '<div class="set-fold" id="' + FOLD_ID + '"' + (state.open ? "" : " hidden") + ">" + lede + fold + "</div>";
    }

    // --- unknown: we could not read whether it is switched on --------------
    // No Install button here. The state was never read, so "install and turn
    // on" would be a write decided by a failure.
    if (ph === "unknown") {
      return card(state.loadErr ? "" : RETRY, "",
        '<p class="tbok">Whether the tool budget is switched on in your Hermes config could ' +
        "not be read, so nothing about it is shown here. Nothing has been changed. " +
        "Once that is fixed this will show the real state; until then it will not " +
        "offer to install anything.</p>" + staleHTML(d));
    }

    // --- setup: the plugin is not installed or not enabled in the config ----
    if (ph === "setup") {
      return card(btn("install", state.busy ? "Installing…" : "Install and turn on", state.busy), "",
        staleHTML(d) +
        '<label class="tbrs"><input type="checkbox" data-restart' + (state.restart ? " checked" : "") +
        ">Restart the agent backend too</label>" +
        '<p class="tbfoot"><span class="tbm">Installing links this copy of Hermes Assistant’s ' +
        '<span class="tbcode">hermes-plugins/tool-budget</span> into ' +
        '<span class="tbcode">~/.hermes/plugins</span> and adds it to ' +
        '<span class="tbcode">plugins.enabled</span> in your Hermes config, ' +
        "after making a timestamped backup of it.</span></p>");
    }

    // --- live (or waiting for the one restart that loads the plugin) --------
    var list = sizes(d), max = Number(s.max_chars);
    var seg = ONE.seg({ name: NAME, off: !on, value: state.busy && state.saving != null ? state.saving : max,
      items: list.map(function (c) { return [c.chars, kchars(c.chars), kchars(c.chars) + " characters"]; }) });
    var worth = '<table class="tbt"><thead><tr><th scope="col">Longest result</th><th scope="col">Tokens</th>' +
      '<th scope="col">Of the window</th></tr></thead><tbody>' + list.map(function (c) {
        return "<tr><td><b>" + E(kchars(c.chars)) + " chars</b>" +
          (Number(c.chars) === max ? " <i>" + (on ? "in use" : "chosen, switched off") + "</i>" : "") +
          "</td><td>~" + E(num(c.est_tokens)) + "</td><td>" + E(pct(c.pct_window)) + "</td></tr>";
      }).join("") + "</tbody></table>";

    var body =
      row("Shorten long results", "Off means every tool result enters the "
          + "conversation in full, however long it is.",
          sw("enabled", on, "Shorten long results")) + said(state, "enabled") +
      row("Save the full output",
          "Writes the untrimmed result to ~/.hermes/dashboard/spill, kept for "
          + "seven days, so the assistant can read the rest on request.",
          sw("spill", s.spill !== false, "Save the full output", !on)) + said(state, "spill");

    var t = (d.stats || {}).today || {};
    var tools = Object.keys(t.tools || {}).sort(function (a, b) {
      return (t.tools[b] - t.tools[a]) || a.localeCompare(b);
    }).map(function (k) { return k + " " + t.tools[k]; }).join("  ·  ");

    var save = '<p class="tbsave"><span class="tbm">' + E(savingsLine(d)) + "</span></p>" +
      (tools ? '<p class="tbtools">' + E(tools) + "</p>" : "");

    return card(ph === "pending" ? btn("restart", state.busy && state.errAt === "restart" ? "Restarting…" : "Restart the agent backend", state.busy) : "", seg,
      staleHTML(d) + (ph === "pending" ? '<p class="tbwarn">' + E(d.restart_note || "") + "</p>" : "") +
      worth + body + save +
      '<p class="tbfoot"><span class="tbm">Enforced by the <span class="tbcode">tool-budget</span> ' +
      "plugin inside the agent, so it applies to chat, Telegram and background " +
      "runs alike. A change counts from the next tool call, with no restart. The " +
      "agent’s own limit for each tool still comes first (terminal 50k " +
      "characters, read_file 100k, web_extract 15k). This one comes after them, " +
      "and is the only one measured against your context window.</span></p>");
  }

  // ---- data ----------------------------------------------------------------
  // an error status is a failure whatever its body says
  function checked(j, r) {
    return j && typeof j === "object" && r && r.status >= 400
      ? Object.assign({}, j, { ok: false }) : j;
  }
  async function jget(url) {
    try {
      var r = await fetch(url);
      return checked(await r.json(), r);
    } catch (e) { return null; }
  }
  async function jpost(url, body) {
    try {
      var r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body || {})
      });
      return checked(await r.json(), r);
    } catch (e) { return null; }
  }

  // R2-27: load() owns S.loadErr and never touches S.err. send() re-syncs with
  // load() after a failed save, and when load() reset S.err the failure
  // message vanished in the same tick while the optimistic switch reverted.
  async function load() {
    var j = await jget("/api/tool/budget");
    S.loaded = true;
    if (!j || j.ok === false) {         // what an earlier read brought stays
      S.failed = reason(j);
      S.loadErr = "Could not load this setting: " + S.failed;
      return;
    }
    S.data = j;
    S.failed = S.loadErr = "";
  }

  // What one of the two switches came to also stands under that switch; the row
  // has the alert, because the fold may be closed by then.
  var ROWS = { enabled: 1, spill: 1 };
  function said(state, at) {
    if (state.errAt !== at) return "";
    return state.err ? '<p class="tberr">' + E((state.errPre || "") + state.err) + "</p>"
         : state.note ? '<p class="tbok" role="status">' + E(state.note) + "</p>" : "";
  }

  async function send(body, okNote) {
    S.busy = true;
    S.err = S.errPre = "";
    S.errAt = Object.keys(body || {})[0] || "";
    S.note = "";
    S.saving = body && body.max_chars != null ? body.max_chars : null;
    paint();
    var j = await jpost("/api/tool/budget", body);
    S.busy = false;
    S.saving = null;
    if (!j || j.ok === false) {
      S.err = refused(j);
      S.errPre = "Not saved: ";
      await load();                       // re-sync, so an optimistic UI reverts
      paint();
      return null;
    }
    S.data = j;
    S.failed = S.loadErr = "";         // j IS a fresh read: the full payload
    if (j.restart_error) S.err = "The service restart failed: " + refused({ error: j.restart_error });
    else if (okNote) S.note = okNote;
    paint();
    return j;
  }

  // ---- mount ---------------------------------------------------------------
  function wire(card) {
    if (!card || !card.querySelectorAll) return;
    var again = card.querySelector('button[data-act="retry"]');
    if (again) again.onclick = function () {
      try { again.focus({ preventScroll: true }); } catch (e) {}   // WebKit does not focus a clicked button
      refresh();
    };

    Array.prototype.slice.call(card.querySelectorAll("button.tbsw"))
      .forEach(function (el) {
        el.onclick = function () {
          if (el.disabled || S.busy) return;
          var act = el.getAttribute("data-act");
          var next = el.getAttribute("aria-checked") !== "true";
          el.setAttribute("aria-checked", next ? "true" : "false");  // optimistic
          var patch = {};
          patch[act] = next;
          send(patch, act === "enabled"
            ? (next ? "Long results will be shortened" : "Tool results pass through in full")
            : (next ? "Full outputs will be saved" : "Full outputs will not be saved"));
        };
      });

    W.hermesSetOne.wire(card, {
      pick: function (v) {
        if (S.busy) return;
        send({ max_chars: Number(v) }, phase(S.data) === "pending" ? "Saved: " + kchars(v) + " characters."
          : "Saved. The next tool result is cut at " + kchars(v) + " characters.");
      },
      more: function (open) { S.open = open; }
    });

    var rs = card.querySelector("input[data-restart]");
    if (rs) rs.onchange = function () { S.restart = !!rs.checked; };

    var ins = card.querySelector('button[data-act="install"]');
    if (ins) ins.onclick = function () {
      if (S.busy) return;
      var body = { install: true };
      if (S.restart) {
        var ok = true;
        try {
          if (typeof W.confirm === "function") {
            ok = W.confirm("Restart the agent backend now?\n\nAny answer the " +
                           "agent is writing right now will be interrupted.");
          }
        } catch (e) { ok = true; }
        if (!ok) return;
        body.restart = true;
      }
      S.restart = false;
      send(body, "Installed and turned on.");
    };

    var rb = card.querySelector('button[data-act="restart"]');
    if (rb) rb.onclick = function () {
      if (S.busy) return;
      var ok = true;
      try {
        if (typeof W.confirm === "function") {
          ok = W.confirm("Restart the agent backend now?\n\nAny answer the " +
                         "agent is writing right now will be interrupted.");
        }
      } catch (e) { ok = true; }
      if (!ok) return;
      send({ restart: true }, "The agent service was restarted.");
    };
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
    var doc = D(); if (!doc) return;
    var panel = doc.getElementById(PANEL_ID);
    // No panel yet => wait for the next mindExtras() pass. Deliberately NOT
    // falling back to #view-mind: the shell's relocator files an unknown id
    // under sec-system, and this card belongs beside Prompt budget.
    if (!panel) return;
    var body = panel.querySelector(".set-body") || panel;
    var el = doc.getElementById(CARD_ID) || node;
    if (!el) {
      el = node = doc.createElement("section");
      el.id = CARD_ID;
      el.className = "card glass set-legacy";
      el.setAttribute("data-join", "mid");
      if (typeof W.hermesCardStays === "function") W.hermesCardStays(el, body);
      // the page was left: the next visit starts with the row as it stands
      W.hermesSetOne.left(PANEL_ID, function () {
        if (!S.open && !S.note && !S.err) return;
        S.open = false; S.note = S.err = "";                // a refused change was seen, and undone
        paint();
      });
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

  async function mount() {
    var doc = D();
    if (!doc || !doc.getElementById(PANEL_ID)) return;
    if ((!S.loaded || S.failed) && !loading) {
      loading = true;
      S.failed = "";
      paint();                            // the loading shell, never an empty panel
      try { await load(); }
      catch (e) { S.failed = "not available"; S.loaded = true; }
      loading = false;
    }
    paint();
  }

  async function refresh() { S.loaded = false; await mount(); }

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
  W.hermesToolBudget = {
    cardHTML: cardHTML, CSS: CSS, savingsLine: savingsLine, phase: phase,
    staleHTML: staleHTML, num: num, kchars: kchars, pct: pct, bytes: bytes,
    mount: mount, paint: paint, state: S, load: load, send: send,
    refresh: refresh
  };
})();
