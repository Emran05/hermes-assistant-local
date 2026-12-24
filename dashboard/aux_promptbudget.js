// aux_promptbudget.js — "Tools it can use": Settings › Models, first of the
// three joined rows of "How it runs".
//
// THE ROW: one sentence and Full / Balanced / Focused. A pick saves at once
// (POST /api/prompt/budget {profile}); the sentence then says what it came to.
// The row never sends a restart: conversations that are open keep their tools
// until the agent service restarts, and the sentence says so.
//
// THE FOLD, behind the chevron: what each choice costs, measured, not guessed.
// Every FRESH conversation prefills the same prefix before the first token; on
// this Mac that is ~20.5k tokens at ~750 tok/s, 25-28 seconds of waiting, and
// the tool schemas are the biggest single item in it. Then the tools one by one
// with Apply, the restart checkbox with its confirm, and where it is written.
// Ticks are only sent by Apply.
//
// PLACEMENT. A card mounted directly into #sec-models, never into #view-mind:
// the shell's relocator would file it under System & Data. If the panel is not
// built yet the card waits for the next mindExtras() pass. The row itself (its
// markup, the keyboard of the segments, the chevron) is hermesSetOne, from the
// same aux_settings_shell.js that builds the panel.
//
// Design laws (CLAUDE.md): zero emoji — including in the toolset labels, whose
// CLI-side names ship with one (the server strips it) — 12-hour clock, esc() on
// every interpolation, tabular numerals on every number, explicit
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

  var CARD_ID = "mind-extra-promptbudget";
  var PANEL_ID = "sec-models";
  var SEL = "#" + CARD_ID;
  var NARROW = ':where(.stage[data-room~="560"]) ';      // a page of 560px or less (hermesRoom)

  var NAME = "Tools it can use";
  var FOLD_ID = "promptbudget-fold";   // not "mind-extra-…": expand.js clears those away

  var S = {
    data: null,       // the GET /api/prompt/budget payload
    loaded: false,
    failed: "",      // why the last read failed: Retry, and the next mount asks again
    busy: false,      // a save is in flight
    saving: "",       // the segment that save is for ("" = it is Apply's)
    at: "",           // where that save was made: "row" or "fold"
    err: "",
    note: "",         // what the last pick in the row came to
    choice: null,     // "lean" | "full" | "focused" | "custom": what the ticks amount to
    picked: null,     // Set-like object {key: true} for the ticks
    open: false,      // the fold: closed again each time the page is left
    restart: false,   // "restart the agent service too" checkbox
    result: null      // {before, after, changed} of the last Apply
  };

  var RETRY = '<button type="button" class="ghost" data-act="retry">Retry</button>';

  // ---- pure helpers (exported for the headless harness) --------------------
  function num(n) {
    var v = Number(n);
    if (!isFinite(v)) return "—";
    return v.toLocaleString ? v.toLocaleString("en-US") : String(v);
  }

  function secs(n) {
    var v = Number(n);
    if (!isFinite(v)) return "—";
    return (Math.round(v * 10) / 10).toFixed(1) + " s";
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

  // What a tool said about itself, without the exception name in front of its
  // sentence; a bare name (or "KeyError: 'x'") goes through reason().
  function said(t) {
    var rest = String(t || "").replace(/\b\w*(?:Error|Exception|Timeout|Expired): */g, "").trim();
    return rest && !/^'[^']*'$/.test(rest) ? rest : reason({ error: t });
  }

  function kb(bytes) {
    var v = Number(bytes);
    if (!isFinite(v)) return "—";
    return (Math.round(v / 102.4) / 10).toFixed(1) + " KB";
  }

  // The keys a given choice would send. PURE — the harness drives every branch.
  function selectionFor(state) {
    var d = state.data || {};
    if (state.choice === "full") return null;                 // profile: full
    // "lean" is the wire name of the Balanced profile — it shipped under that
    // name and the config key is kept so an older config still resolves.
    if (state.choice === "lean") return (d.lean_profile || []).slice();
    if (state.choice === "focused") return (d.focused_profile || []).slice();
    var out = [];
    var rows = d.toolsets || [];
    for (var i = 0; i < rows.length; i++) {
      if (state.picked && state.picked[rows[i].key]) out.push(rows[i].key);
    }
    return out;
  }

  // Which of the three the current checkbox set corresponds to. Comparing SETS,
  // not order, so a hand-ticked list that happens to equal a named profile
  // reads as that profile rather than as a nameless Custom.
  function classify(picked, lean, keys, focused) {
    var on = [], i;
    for (i = 0; i < (keys || []).length; i++) if (picked[keys[i]]) on.push(keys[i]);
    var all = (keys || []).slice().sort().join(",");
    var sel = on.slice().sort().join(",");
    if (sel === (lean || []).slice().sort().join(",")) return "lean";
    if (sel === (focused || []).slice().sort().join(",")) return "focused";
    if (sel === all) return "full";
    return "custom";
  }

  // The profile in use. With the tool registry unread the server cannot resolve
  // it and answers "custom"; the saved list itself still says which it is.
  function inUse(d) {
    if (d.profile !== "custom" || !d.probe_error || d.selection === undefined) return d.profile || "custom";
    function key(list) { return (list || []).slice().sort().join(","); }
    var sel = key(d.selection);
    return d.selection === null || sel === "hermes-cli" ? "full"
         : sel === key(d.lean_profile) ? "lean" : sel === key(d.focused_profile) ? "focused" : "custom";
  }

  // Estimated prefix for an arbitrary checkbox set, so the numbers move BEFORE
  // Apply. Deliberately additive over the per-toolset schema sizes: those are
  // measured standalone by the server and a couple of tools appear in two
  // toolsets, so this is an estimate for the preview only — the authoritative
  // before/after comes back from the POST, resolved by the agent itself.
  function estimate(data, picked) {
    if (!data || !data.current) return null;
    var rows = data.toolsets || [], i, r;
    var delta = 0, tools = 0, changed = false;
    for (i = 0; i < rows.length; i++) {
      r = rows[i];
      var want = !!(picked && picked[r.key]);
      if (want === !!r.enabled) continue;
      changed = true;
      delta += (want ? 1 : -1) * (Number(r.bytes) || 0);
      tools += (want ? 1 : -1) * (Number(r.tools) || 0);
    }
    if (!changed) return null;
    var bytes = (Number(data.current.tools_json_bytes) || 0) + delta;
    var bpt = Number(data.bytes_per_token) || 3.6;
    var rate = Number(data.prefill_tok_s) || 750;
    var sp = 0;
    try { sp = Number(data.prompt_size.system_prompt.bytes) || 0; } catch (e) { sp = 0; }
    var toks = Math.round((sp + bytes) / bpt);
    return {
      tools_json_bytes: bytes,
      tool_count: (Number(data.current.tool_count) || 0) + tools,
      est_tokens: toks,
      est_seconds: Math.round((toks / rate) * 10) / 10
    };
  }

  // ---- styles --------------------------------------------------------------
  function CSS() {
    return "<style>" +
      SEL + " h2,"+ SEL + " h3{margin:0}" +
      SEL + " .pblede{margin:12px 0 0;font-size:13px;line-height:20px;" +
        "color:var(--muted);text-wrap:pretty;max-width:72ch}" +
      SEL + " h3.pbh{margin:24px 0 4px;font-size:13px;line-height:20px;font-weight:500;color:var(--ink)}" +
      // what each choice costs
      SEL + " .pbwrap{overflow-x:auto;margin:12px 0 0}" +
      SEL + " table.pbt{border-collapse:collapse;width:100%;font-size:12px;line-height:16px;" +
        "font-variant-numeric:tabular-nums}" +
      SEL + " .pbt th{font-weight:500;color:var(--muted);vertical-align:bottom;white-space:nowrap}" +
      SEL + " .pbt :is(th,td){text-align:right;padding:8px 0 8px 16px}" +
      SEL + " .pbt :is(th,td):first-child{text-align:left;padding-left:0;min-width:128px}" +
      SEL + " .pbt td{color:var(--ink);border-top:1px solid var(--hairline);vertical-align:top;white-space:nowrap}" +
      SEL + " .pbt td:first-child{white-space:normal}" +
      SEL + " .pbt b{font-size:13px;font-weight:500}" +
      SEL + " .pbt :is(i,small){font-style:normal;font-size:12px;color:var(--muted)}" +
      SEL + " .pbt small{display:block;text-wrap:pretty;max-width:56ch}" +
      SEL + " .pbt tr.is-est td{color:var(--warn-ink)}" +
      NARROW + SEL + " .pbt th{white-space:normal}" + NARROW + SEL + " .pbt :is(th,td){padding-left:12px}" +
        NARROW + SEL + " .pbt :is(th,td):first-child{min-width:96px}" +
      SEL + " .pbskill{margin:0;padding:8px 0 0;border-top:1px solid var(--hairline);font-size:12px;" +
        "line-height:16px;color:var(--muted);font-variant-numeric:tabular-nums}" +
      // the tools, one by one: two columns where the page has the room
      SEL + " .pbhead{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px;margin:24px 0 4px}" +
      SEL + " .pbhead h3.pbh{margin:0 auto 0 0}" +
      SEL + " .pbhead>span{font-size:12px;line-height:16px;color:var(--muted)}" +
      SEL + " .pbhead button{position:relative}" +
      SEL + " .pbhead button::after{content:'';position:absolute;inset:-5px 0}" +
      SEL + " ul.pbts{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:minmax(0,1fr);column-gap:32px}" +
      ":where(.stage:not([data-room~=\"759\"])) " + SEL + " ul.pbts{grid-template-columns:repeat(2,minmax(0,1fr))}" +
      SEL + " ul.pbts li{border-top:1px solid var(--hairline)}" +
      SEL + " ul.pbts label{display:grid;grid-template-columns:18px minmax(0,1fr) auto;" +
        "gap:0 12px;align-items:center;padding:8px 0;min-height:40px;" +
        "box-sizing:border-box;cursor:pointer}" +
      SEL + " ul.pbts input{margin:0}" +
      SEL + " ul.pbts .pbname{font-size:13px;line-height:20px;color:var(--ink);font-weight:500}" +
      SEL + " ul.pbts .pbdet{grid-column:2;font-size:12px;color:var(--muted);" +
        "line-height:16px;text-wrap:pretty}" +
      SEL + " ul.pbts .pbsz{font-size:12px;color:var(--muted);" +
        "font-variant-numeric:tabular-nums;white-space:nowrap}" +
      SEL + " ul.pbts li.is-empty .pbname{color:var(--muted)}" +
      // actions + result
      SEL + " .pbbar{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:12px 0 0}" +
      // Apply is a DEFAULT button (homogeneity pass: a per-card commit is never
      // a filled accent); with nothing to commit it takes the quiet disabled look
      SEL + " button.pbb{position:relative}" +
      // 32px to the eye, 40px to the pointer (measured inside the 1px border)
      SEL + " button.pbb::after{content:'';position:absolute;inset:-5px 0}" +
      SEL + " label.pbrs{display:flex;align-items:center;gap:8px;font-size:12px;" +
        "color:var(--muted);cursor:pointer;min-height:32px}" +
      SEL + " label.pbrs input{margin:0}" +
      SEL + " .pbres{margin:12px 0 0;font-size:12px;line-height:16px;color:var(--ink);" +
        "font-variant-numeric:tabular-nums}" +
      SEL + " .pbres b{font-weight:500}" +
      SEL + " .pbok{margin:4px 0 0;max-width:72ch;font-size:12px;line-height:16px;color:var(--muted)}" +
      SEL + " .pberr{margin:12px 0 0;max-width:72ch;font-size:12px;line-height:16px;color:var(--bad-ink)}" +
      SEL + " .pbfoot{margin:16px 0 0;padding-top:12px;border-top:1px solid var(--hairline);" +
        "font-size:12px;line-height:16px;color:var(--muted);text-wrap:pretty}" +
      // the hairline spans the card, the words keep a reading measure
      SEL + " .pbfoot span.pbm{display:block;max-width:72ch}" +
      SEL + " .pbcode{font-family:var(--mono);overflow-wrap:anywhere;" +
        "padding:0 4px;border-radius:var(--radius-xs);background:var(--chip)}" +
      "</style>";
  }

  // ---- markup --------------------------------------------------------------
  // the row's second line: what the choice in use leaves out
  var ABOUT = {
    full: "Full leaves nothing out.",
    lean: "Balanced leaves out browser use, speech, and making images or video.",
    focused: "Focused also leaves out screen control, sub-agents and past-chat search."
  };
  // ticks the fold holds that Apply has not sent: said in the row, because they
  // may be behind the chevron
  function unsaved(state, d) {
    return state.picked && (estimate(d, state.picked) || state.choice && state.choice !== inUse(d))
      ? "<span data-unsaved>" + (state.note ? " Other changes are not saved yet." : " Changes not saved yet.") + "</span>" : "";
  }
  function subHTML(state, d) {
    if (state.err) return '<div class="set-row-err' + (/^Could not load/.test(state.err) ? " quiet" : "") + '" role="alert">' + E(state.err) + "</div>";
    if (state.busy) return '<div class="set-row-sub" role="status">Saving…</div>';
    if (state.note) return '<div class="set-row-sub" role="status">' + E(state.note) + unsaved(state, d) + "</div>";
    var key = inUse(d), n = Number((d.current || {}).tool_count);
    return (d.prompt_size_error || d.probe_error
        ? '<div class="set-row-err quiet">Part of this could not be measured, so the figures inside are not complete.</div>' : "") +
      '<div class="set-row-sub">' + E(ABOUT[key] ? "Fewer is faster. " + ABOUT[key]
      : "Your own selection" + (n > 0 ? ", " + num(n) + " tools" : "") + ". Fewer is faster.") + unsaved(state, d) + "</div>";
  }

  // one line of "what each choice costs"
  function costHTML(r, name, about, tag, est) {
    var saved = Number(r.pct_saved) || 0;
    return "<tr" + (est ? ' class="is-est"' : "") + "><td><b>" + E(name) + "</b>" + (tag ? " <i>" + E(tag) + "</i>" : "") +
      (about ? "<small>" + E(about) + "</small>" : "") + "</td><td>" + E(num(r.est_tokens)) +
      (saved > 0 ? " <i>&minus;" + E(saved.toFixed(0)) + "%</i>" : "") + "</td><td>" + E(secs(r.est_seconds)) +
      "</td><td>" + E(num(r.tool_count)) + "</td><td>" + E(kb(r.tools_json_bytes)) + "</td></tr>";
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

    var cur = d.current || {}, live = inUse(d);
    var est = estimate(d, state.picked || {});

    // the choices, straight off the server's profile table so the card, the
    // README and the plan doc quote one piece of arithmetic
    var byKey = {}, order = [];
    (d.profiles || []).forEach(function (r) { byKey[r.key] = r; });
    (d.profile_order || ["full", "lean", "focused"]).forEach(function (k) { if (byKey[k]) order.push(byKey[k]); });

    var row = ONE.row({ name: NAME, sub: subHTML(state, d), act: state.failed ? RETRY : "",
      seg: ONE.seg({ name: NAME, value: state.busy && state.saving || live,
                     items: order.map(function (r) { return [r.key, r.label]; }) }),
      fold: FOLD_ID, open: state.open });

    // A measurement that half failed still answers ok:true — the config and the
    // profile table are real — but the numbers are then NOT what the labels
    // say, so both failures stand above the figures.
    //   prompt_size failed -> the system prompt was counted as zero, so the
    //     tokens and seconds are the tool schemas alone. Say so on the labels,
    //     not only in the notice.
    //   probe failed -> the toolset list and every per-toolset size are this
    //     module's fallback constants, not the agent's own answer.
    var psBad = !!d.prompt_size_error;
    var probeBad = !!d.probe_error;
    var notices = "";
    if (psBad) {
      notices += '<p class="pberr">The system prompt could not be measured, so ' +
        "the tokens and first-word times below count the tool schemas only " +
        "— the real figures are larger. <span class=\"pbcode\">hermes " +
        "prompt-size</span> said: " + E(said(d.prompt_size_error)) + "</p>";
    }
    if (probeBad) {
      notices += '<p class="pberr">The agent’s tool registry could not be read, ' +
        "so the toolset list and its sizes are this dashboard’s built-in " +
        "fallback, not what your agent would load. The probe said: " +
        E(said(d.probe_error)) + "</p>";
    }

    var only = psBad ? "<br><i>tool schemas only</i>" : "";
    var sk = ((d.prompt_size || {}).skills_index || {}).bytes;
    var costs = '<div class="pbwrap"><table class="pbt"><thead><tr><th scope="col">Choice</th><th scope="col">Tokens' + only +
      '</th><th scope="col">First word' + only + '</th><th scope="col">Tools</th><th scope="col">Tool schemas</th></tr></thead><tbody>' +
      order.map(function (r) {
        return r.error ? "" : costHTML(r, r.label, r.gives_up, r.key === live ? "in use" : "");
      }).join("") +
      (live === "custom" ? costHTML(cur, "Your own selection", "", "in use") : "") +
      (est ? costHTML(est, "Your ticks below", "", "estimate, not saved", true) : "") + "</tbody></table></div>" +
      '<p class="pbskill">Every choice carries the skills index' +
      (Number(sk) > 0 ? ", " + E(kb(sk)) + "." : "; its size was not measured.") + "</p>";

    // one checkbox per configurable toolset
    var rows = (d.toolsets || []).slice().sort(function (a, b) {
      return (Number(b.bytes) || 0) - (Number(a.bytes) || 0) ||
             String(a.label).localeCompare(String(b.label));
    });
    var list = rows.map(function (r) {
      var on = !!(state.picked && state.picked[r.key]);
      var empty = !(Number(r.bytes) > 0);
      return '<li class="' + (empty ? "is-empty" : "") + '"><label>' +
        '<input type="checkbox" data-ts="' + E(r.key) + '"' + (on ? " checked" : "") + ">" +
        '<span class="pbname">' + E(r.label) + "</span>" +
        '<span class="pbsz">' + E(empty ? "not available" : kb(r.bytes)) + "</span>" +
        (r.detail ? '<span class="pbdet">' + E(r.detail) + "</span>" : "") +
        "</label></li>";
    }).join("");
    // The rows are ALWAYS non-empty (the server falls back to a static key
    // list when the probe dies), so `rows.length` could never surface a probe
    // failure — `probe_ok` is what says whether these sizes were measured.
    var tools = '<div class="pbhead"><h3 class="pbh">Choose the tools yourself</h3>' +
      (rows.length ? "<span>Tick</span>" + order.map(function (r) {
        return '<button type="button" class="ghost" data-set="' + E(r.key) + '" aria-label="' +
          E("Tick the tools of " + r.label) + '">' + E(r.label) + "</button>";
      }).join("") : "") + "</div>" +
      (rows.length ? '<ul class="pbts">' + list + "</ul>"
        : '<p class="pberr">The toolset list could not be read.</p>');

    // actions
    var dirty = !!est || (state.choice && state.choice !== live);
    var bar = '<div class="pbbar">' +
      '<button type="button" class="pbb" data-act="apply"' +
      (state.busy ? ' aria-disabled="true"' : dirty ? "" : " disabled") + ">" +
      (state.busy && !state.saving ? "Applying…" : "Apply") + "</button>" +
      '<label class="pbrs"><input type="checkbox" data-restart' +
      (state.restart ? " checked" : "") + ">Restart the agent service too</label>" +
      "</div>";

    var out = "";
    if (state.result) {
      var b = state.result.before || {}, a = state.result.after || {};
      if (!state.result.changed) {
        out = '<p class="pbres">Nothing to change — that is already the ' +
          "setting in use.</p>";
      } else {
        var savedT = (Number(b.est_tokens) || 0) - (Number(a.est_tokens) || 0);
        out = '<p class="pbres"><b>' + E(num(b.est_tokens)) + " tokens · " +
          E(secs(b.est_seconds)) + "</b> → <b>" + E(num(a.est_tokens)) +
          " tokens · " + E(secs(a.est_seconds)) + "</b>" +
          (savedT > 0
            ? " — " + E(num(savedT)) + " tokens off every new conversation."
            : ".") +
          "</p>";
      }
      if (state.result.restarted) {
        out += '<p class="pbok">The agent service was restarted.</p>';
      } else if (state.result.changed) {
        out += '<p class="pbok">' + E(d.restart_note || "") + "</p>";
      }
    }

    return CSS() + row +
      '<div class="set-fold" id="' + FOLD_ID + '"' + (state.open ? "" : " hidden") + ">" +
      '<p class="pblede">Every new conversation reads the same text before the ' +
      "model writes a word: the system prompt, the skills index and a " +
      "description of every tool. The tools are the largest " +
      "part, and the part you can turn off.</p>" +
      notices + costs + tools + bar +
      // the row above has the alert; said again where the button is
      (state.err && state.at === "fold" ? '<p class="pberr">' + E(state.err) + "</p>" : "") +
      (out ? '<div role="status">' + out + "</div>" : "") +
      '<p class="pbfoot"><span class="pbm">Measured with <span class="pbcode">hermes prompt-size ' +
      '--platform tui --json</span> plus the agent’s own tool registry. ' +
      "Written to <span class=\"pbcode\">" + E(d.config_key || "") + "</span> in " +
      "your Hermes config, with a timestamped backup. It applies to background " +
      "runs (briefings, the watchtower) and to Hermes in a terminal as well " +
      "— they load the same tools.</span></p>" +
      "</div>";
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

  // what the ticks as they are now amount to
  function amount(d) {
    return classify(S.picked, d.lean_profile || [], (d.toolsets || []).map(function (r) { return r.key; }),
                    d.focused_profile || []);
  }

  // Seed the ticks + the choice from what the server says is live.
  function seed(d) {
    var picked = {};
    (d.toolsets || []).forEach(function (r) { if (r.enabled) picked[r.key] = true; });
    S.picked = picked;
    S.choice = inUse(d);
  }

  async function load(fresh) {
    var j = await jget("/api/prompt/budget" + (fresh ? "?fresh=1" : ""));
    S.loaded = true;
    if (!j || j.ok === false) {         // what an earlier read brought stays
      S.failed = reason(j);
      if (S.data) { S.err = "Could not load this setting: " + S.failed; S.at = "row"; }
      return;
    }
    S.data = j;
    S.failed = S.err = "";
    seed(j);
  }

  // The row: one of the three, at once. Only the choice is sent — never the
  // ticks in the fold, and never a restart, whatever its checkbox says.
  async function pick(key) {
    if (S.busy) return;
    S.saving = key;
    await save({ profile: key }, "row");
  }

  // The fold: the ticks, with the restart when its box is ticked.
  async function apply() {
    if (S.busy) return;
    if (S.restart) {
      var ok = true;
      try {
        if (typeof W.confirm === "function") {
          ok = W.confirm("Restart the agent service now?\n\nAny answer the " +
                         "agent is writing right now will be interrupted.");
        }
      } catch (e) { ok = true; }
      if (!ok) return;
    }
    var body = S.choice === "full" ? { profile: "full" } : { toolsets: selectionFor(S) };
    if (S.restart) body.restart = true;
    S.saving = "";
    await save(body, "fold");
  }

  async function save(body, at) {
    S.busy = true;
    S.at = at;
    S.err = S.note = "";
    S.result = null;
    paint();
    var ticks = JSON.stringify(S.picked);

    var j = await jpost("/api/prompt/budget", body);
    S.busy = false;
    S.saving = "";
    if (!j || j.ok === false) {         // the segment is back where it was
      S.err = "Not saved: " + refused(j);
      paint();
      return;
    }
    if (at === "fold") {
      S.result = { before: j.before, after: j.after, changed: !!j.changed,
                   restarted: !!j.restarted };
      S.restart = false;
    } else {
      S.note = j.changed ? "Saved. New conversations use it; open ones keep their tools until the agent service restarts."
                         : "That is already the setting in use, so nothing was written.";
    }
    if (j.restart_error) S.err = "The service restart failed: " + refused({ error: j.restart_error });
    if (j.budget) {
      var late = JSON.stringify(S.picked) !== ticks ? S.picked : null;
      S.data = j.budget; S.failed = "";
      seed(j.budget);
      if (late) { S.picked = late; S.choice = amount(S.data); }   // ticked while the save was out
    }
    paint();
  }

  // ---- mount ---------------------------------------------------------------
  function wire(card) {
    if (!card || !card.querySelectorAll) return;
    var again = card.querySelector('button[data-act="retry"]');
    if (again) again.onclick = function () {
      try { again.focus({ preventScroll: true }); } catch (e) {}   // WebKit does not focus a clicked button
      refresh();
    };

    var d = S.data || {};

    W.hermesSetOne.wire(card, { pick: pick, more: function (open) { S.open = open; } });

    // the ticks as they are now, and what they amount to
    function ticked() {
      S.result = null;
      S.choice = amount(d);
      paint();
    }
    Array.prototype.forEach.call(card.querySelectorAll("button[data-set]"), function (el) {
      el.onclick = function () {
        try { el.focus({ preventScroll: true }); } catch (e) {}
        var key = el.getAttribute("data-set");
        S.picked = {};
        (key === "lean" ? d.lean_profile || [] : key === "focused" ? d.focused_profile || []
          : (d.toolsets || []).map(function (r) { return r.key; })).forEach(function (k) { S.picked[k] = true; });
        ticked();
      };
    });
    Array.prototype.forEach.call(card.querySelectorAll("input[data-ts]"), function (el) {
      el.onchange = function () {
        S.picked = S.picked || {};
        if (el.checked) S.picked[el.getAttribute("data-ts")] = true; else delete S.picked[el.getAttribute("data-ts")];
        ticked();
      };
    });

    var rs = card.querySelector("input[data-restart]");
    if (rs) rs.onchange = function () { S.restart = !!rs.checked; };

    var b = card.querySelector('button[data-act="apply"]');
    if (b) b.onclick = function () {
      try { b.focus({ preventScroll: true }); } catch (e) {}
      apply();
    };
  }

  var relocatedOnce = false;

  // paint through aux_watchtower.js's focus keeper: the control that had the
  // focus has it again in the new markup, or the card's heading does
  function keep(draw) {
    if (typeof W.hermesKeepFocus === "function") W.hermesKeepFocus(CARD_ID, draw); else draw();
  }

  // ---- cards that stay (shared: the cards after this one look it up as
  // window.hermesCardStays and just mount when it is not there) --------------
  // The page's own chain (expand.js) clears every mind-extra-* card when its
  // read comes in, and these are there before that. They go straight back: the
  // same elements, so what was being typed and the caret are still in them, and
  // the control that had the focus has it again.
  var staying = [], watch = null, focused = null;
  function putBack(records) {
    var a, to = focused, back = false;
    records.forEach(function (r) {
      Array.prototype.forEach.call(r.removedNodes, function (card) {
        if (staying.indexOf(card) < 0 || card.isConnected) return;
        // in the order they went and before the shell's slot, where it keeps
        // them: a card out of place would be moved once more a frame later
        var slot = r.target.querySelector("[data-legacy-slot]");
        r.target.insertBefore(card, slot && slot.parentNode === r.target ? slot : null);
        back = true;
      });
    });
    a = D().activeElement;
    // no preventScroll: a control still on screen does not move, and one the
    // page scrolled away from meanwhile comes back into view
    if (back && to && (!a || a === D().body)) to.focus();
  }
  function stays(card, body) {
    if (typeof W.MutationObserver !== "function") return;
    card.addEventListener("focusin", function (e) { focused = e.target; });
    card.addEventListener("focusout", function (e) {
      // clearing the card blurs it as well, but by the time this runs it is
      // out of the page: any other blur was the owner's
      Promise.resolve().then(function () {
        if (focused === e.target && focused.isConnected && D().activeElement !== focused) focused = null;
      });
    });
    staying.push(card);
    watch = watch || new W.MutationObserver(putBack);
    watch.observe(body, { childList: true });
  }
  W.hermesCardStays = stays;

  var node = null;                       // the card: one element for the page's life

  function paint() {
    var d = D(); if (!d) return;
    var panel = d.getElementById(PANEL_ID);
    // No panel yet => wait. Deliberately NOT falling back to #view-mind: the
    // shell's relocator sends an id it does not know to sec-system, and this
    // card belongs with the model settings, not with logs and backups.
    if (!panel) return;
    var body = panel.querySelector(".set-body") || panel;
    var el = d.getElementById(CARD_ID) || node;
    if (!el) {
      el = node = d.createElement("section");
      el.id = CARD_ID;
      el.className = "card glass set-legacy";
      el.setAttribute("data-join", "first");
      stays(el, body);
      // the page was left: the next visit starts with the row as it stands
      W.hermesSetOne.left(PANEL_ID, function () {
        var old = S.err && S.at === "row" && !S.failed;     // a refused pick was seen, and undone
        if (!S.open && !S.note && !S.result && !old) return;
        S.open = false; S.note = ""; S.result = null;
        if (old) S.err = "";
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
      // one pass so the shell re-indexes its search and drops the panel's
      // "no cards yet" placeholder. Idempotent, and it never touches us (we
      // are not a direct child of #view-mind).
      try { if (typeof W.settingsRelocate === "function") W.settingsRelocate(); } catch (e) {}
    }
  }

  var loading = false;

  async function mount() {
    var d = D();
    if (!d || !d.getElementById(PANEL_ID)) return;
    if ((!S.loaded || S.failed) && !loading) {
      loading = true;
      S.failed = "";
      paint();                       // the "Loading…" row, so the panel is
      try { await load(false); }     // never empty while the probe runs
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
  };

  // headless-harness surface (also handy from the console)
  W.hermesPromptBudget = {
    cardHTML: cardHTML, CSS: CSS, estimate: estimate, classify: classify,
    selectionFor: selectionFor, inUse: inUse, num: num, kb: kb, secs: secs,
    mount: mount, paint: paint, apply: apply, pick: pick, state: S,
    refresh: refresh
  };
})();
