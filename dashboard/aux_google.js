// aux_google.js — Google connection card (P2.5, safety-narrowed).
//
// Auto-served at /aux_google.js.  Chains onto window.mindExtras (same pattern
// as aux_trust.js) and renders one card (#mind-extra-google) into #view-mind:
// a status chip (Not connected / Connected · read-only / Reconnect needed —
// the last refresh failed, C21) plus a 3-step connect
// wizard (paste client_secret JSON → open Google consent → paste the redirect
// URL back).  Talks only to the local /api/google/* routes; the pasted client
// secret goes straight to the backend and is never re-displayed.
//
// Reuses index.html globals esc(), animate() (Motion One), REDUCE — all
// typeof-guarded so a headless harness never throws.  Zero emoji, bespoke SVG
// only, 12-hour time — per CLAUDE.md design laws.

(function () {
  "use strict";

  // ---- self-hook: chain onto the existing Mind-extras entry point ----------
  var prev = window.mindExtras;
  window.mindExtras = async function () {
    if (typeof prev === "function") { try { await prev(); } catch (e) {} }
    try { await googlePanel(); } catch (e) {}
  };

  var CARD = "mind-extra-google";

  // ---- wizard state (survives re-renders; never holds secret bytes) --------
  var GW = { open: false, step: 1, authUrl: "", err: "", lastSt: null };

  // ---- tiny helpers --------------------------------------------------------
  function E(s) { return (typeof esc === "function") ? esc(s) : String(s == null ? "" : s); }
  function doc() { return (typeof document !== "undefined") ? document : null; }
  function RM() {
    if (typeof REDUCE !== "undefined") return !!REDUCE;
    try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion:reduce)").matches); }
    catch (e) { return false; }
  }
  // "4:10 PM" today, "Dec 21, 4:10 PM" any other day
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function t12(ts) {
    var n = Number(ts);
    if (!isFinite(n) || n <= 0) return "";
    var d = new Date(n * 1000), h = d.getHours(), m = d.getMinutes();
    var ap = h >= 12 ? "PM" : "AM";
    h = h % 12; if (h === 0) h = 12;
    var t = h + ":" + (m < 10 ? "0" + m : m) + " " + ap, now = new Date();
    if (d.toDateString() === now.toDateString()) return t;
    return MON[d.getMonth()] + " " + d.getDate() +
      (d.getFullYear() !== now.getFullYear() ? ", " + d.getFullYear() : "") + ", " + t;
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
  function slideIn(el) {
    if (!el || RM() || typeof animate !== "function") return;
    try {
      animate(el, { opacity: [0, 1], transform: ["translateY(7px)", "translateY(0)"] },
        { duration: 0.28, easing: [0.22, 0.61, 0.36, 1] });
    } catch (e) {}
  }

  // ---- bespoke SVG (currentColor stroke; no emoji) -----------
  var G_MARK = '<svg class="ic gc-mark" viewBox="0 0 24 24" aria-hidden="true">' +
    '<rect x="3" y="5" width="18" height="15" rx="3" ' +
    'fill="none" stroke="currentColor" stroke-width="1.5"/>' +
    '<path d="M3.6 7.2 12 13.4l8.4-6.2" fill="none" stroke="currentColor" ' +
    'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path d="M8 2.8v3.4M16 2.8v3.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
  var SHIELD_SVG = '<svg class="gc-sh" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">' +
    '<path d="M12 2 4 5v6c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10V5z" ' +
    'fill="none" stroke="currentColor" stroke-width="1.5"/>' +
    '<path d="M8.6 12.2l2.2 2.2 4.4-4.6" fill="none" stroke="currentColor" ' +
    'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var CHECK_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">' +
    '<path d="M4.5 12.5l5 5 10-11" fill="none" stroke="currentColor" ' +
    'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var OPEN_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">' +
    '<path d="M9 5h10v10M19 5 8 16" fill="none" stroke="currentColor" ' +
    'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  // ---- one-time CSS --------------------------------------------------------
  function injectCss() {
    var d = doc(); if (!d || d.getElementById("google-css")) return;
    var s = d.createElement("style");
    s.id = "google-css";
    s.textContent = [
      "#mind-extra-google .gc-mark{color:var(--muted)}",
      // status: a quiet tag with a dot, sentence case
      ".gc-chip{display:inline-flex;align-items:center;gap:8px;font-size:12px;line-height:16px;font-weight:500;",
      "padding:2px 8px;border-radius:var(--radius-xs);color:var(--muted);background:var(--chip)}",
      ".gc-chip i{width:6px;height:6px;border-radius:50%;background:var(--gcc);font-style:normal}",
      // the read-only promise: one quiet line with a hairline above, no box
      ".gc-note{display:flex;align-items:center;gap:8px;padding:12px 0 0;margin:12px 0;",
      "font-size:12px;line-height:16px;color:var(--muted);border-top:1px solid var(--hairline)}",
      ".gc-note .gc-sh{flex:0 0 auto;color:var(--muted)}",
      ".gc-note b{color:var(--ink);font-weight:500}",
      ".gc-lede{font-size:13px;color:var(--muted);margin:8px 0 4px;line-height:20px;max-width:68ch}",
      ".gc-scopes{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 0}",
      ".gc-scope{font-size:12px;line-height:16px;font-weight:500;padding:2px 8px;border-radius:var(--radius-xs);color:var(--ink);",
      "background:var(--chip);display:inline-flex;align-items:center;gap:4px}",
      ".gc-scope svg{color:var(--muted)}",
      // 32px to the eye, 40px to the pointer (the border is outside the inset)
      "#mind-extra-google button{position:relative}#mind-extra-google button::after{content:\"\";position:absolute;inset:-5px 0}",
      ".gc-band{font-size:13px;line-height:20px;font-weight:500;color:var(--ink);",
      "margin:16px 0 8px;display:flex;align-items:center;gap:8px}",
      ".gc-band .gc-rule{flex:1;height:1px;background:var(--hairline)}",
      ".gc-miss{font-size:12px;color:var(--muted);padding:2px 0;line-height:16px}",
      ".gc-row{display:flex;align-items:center;gap:12px;margin-top:16px}",
      // setup steps: a numbered list split by hairlines, not boxes in a box
      ".gc-step{border-top:1px solid var(--hairline);margin:0}",
      ".gc-step:first-child{border-top:none}",
      ".gc-shead{display:flex;align-items:center;gap:12px;padding:8px 0;min-height:36px;box-sizing:border-box;font-size:13px;",
      "line-height:20px;font-weight:400;color:var(--muted)}",
      ".gc-step.gc-on .gc-shead{color:var(--ink);font-weight:500}",
      ".gc-dot{flex:0 0 auto;width:20px;height:20px;border-radius:50%;display:inline-flex;align-items:center;",
      "justify-content:center;font-family:var(--mono);font-size:12px;font-weight:500;font-variant-numeric:tabular-nums;color:var(--muted);",
      "background:var(--chip)}",
      ".gc-step.gc-on .gc-dot{color:var(--iris-ink,#fff);background:var(--iris)}",
      ".gc-step.gc-done .gc-dot{color:var(--ink);background:var(--chip)}",
      ".gc-sbody{padding:0 0 16px 32px;font-size:13px;color:var(--muted);line-height:20px}",
      // an outbound / reference link (one of the two link roles)
      ".gc-sbody a{color:var(--ink);text-decoration:underline;text-decoration-color:var(--hairline);text-underline-offset:2px}",
      ".gc-sbody a:hover{text-decoration-color:currentColor}",
      ".gc-ta{width:100%;min-height:76px;resize:vertical;margin-top:8px;border-radius:var(--radius-sm);padding:8px 12px;",
      "font-family:var(--mono);font-size:12px;color:var(--ink);",
      "background:var(--field);border:1px solid var(--field-edge);box-sizing:border-box}",
      ".gc-in{width:100%;margin-top:8px;border-radius:var(--radius-sm);min-height:32px;padding:4px 12px;line-height:22px;box-sizing:border-box;",
      "font-family:var(--mono);font-size:12px;color:var(--ink);",
      "background:var(--field);border:1px solid var(--field-edge)}",
      ".gc-url{margin-top:8px;padding:8px 12px;border-radius:var(--radius-sm);background:var(--glass-2);",
      "font-family:var(--mono);font-size:12px;",
      "color:var(--muted);word-break:break-all;max-height:60px;overflow:auto}",
      ".gc-err{color:var(--bad-ink);font-size:12px;margin-top:8px;line-height:16px;max-width:72ch}",
      ".gc-tiny{font-size:12px;color:var(--muted);margin-top:8px;line-height:16px;max-width:72ch}",
      ".gc-btnrow{display:flex;gap:8px;margin-top:12px;align-items:center;flex-wrap:wrap}",
      ".gc-skel{height:44px;border-radius:var(--radius-sm);margin:8px 0;",
      "background:linear-gradient(90deg,var(--glass-2),var(--glass),var(--glass-2));",
      "background-size:200% 100%;animation:gcsh 1.3s linear infinite}",
      "@keyframes gcsh{0%{background-position:200% 0}100%{background-position:-200% 0}}",
      "@media (prefers-reduced-motion:reduce){.gc-skel{animation:none}}",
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
      "<h2>" + G_MARK + "Google" +
      '<span class="tiny" style="margin-left:auto">' + E(tinyText || "") + "</span></h2>" +
      '<div class="body">' + bodyHtml + "</div>";
    if (!old) grid.appendChild(s);
    if (!loading) giveBack(s);
    return s;
  }

  async function jpost(url, data) {
    var r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data || {}),
    });
    var j = null;
    try { j = await r.json(); } catch (e) { j = { ok: false, error: "bad_response" }; }
    return j || { ok: false, error: "bad_response" };
  }

  var NO_ANSWER = "The dashboard did not answer", HIT = "The dashboard hit an error.";
  function errText(j) {
    if (!j) return "Something went wrong.";
    if (j.error === "network" || j.error === "bad_response") return NO_ANSWER;
    var bits = [];
    if (j.hint) bits.push(j.hint);
    if (j.upstream) bits.push("Google said: " + j.upstream);
    if (!bits.length && j.error) {
      var why = plain(j.error);
      // the server's words for an error inside it: no reason to give the owner
      bits.push(why === "not available" ? HIT : why.replace(/_/g, " "));
    }
    return bits.join(" ") || "Something went wrong.";
  }

  // The app's own clipboard bridge first, else the browser's: true only once
  // the text was really handed over (writeText() can refuse).
  function copyText(text) {
    try {
      var h = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.hermesClipWrite;
      if (h) { h.postMessage({ action: "write", text: text }); return Promise.resolve(true); }
    } catch (e) {}
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
      }
    } catch (e) {}
    return Promise.resolve(false);
  }

  // ---- entry point ---------------------------------------------------------
  async function googlePanel() {
    var d = doc(); if (!d) return;
    var grid = d.getElementById("view-mind");
    if (!grid) return;
    injectCss();
    mount(grid, '<div class="gc-skel"></div><div class="gc-skel"></div>', "", true);
    var st;
    try {
      var r = await fetch("/api/google/status", { cache: "no-store" });
      st = await r.json();
    } catch (e) { renderError(grid); return; }
    if (!st || st.ok === false) { renderError(grid); return; }
    render(grid, st);
  }

  function renderError(grid) {
    var s = mount(grid,
      '<div class="gc-tiny" role="status" style="margin-top:0;font-size:13px;line-height:20px">Could not load the Google connection' +
      '<button class="ghost" id="gc-retry" style="margin-left:8px">Retry</button></div>', "");
    if (!s) return;
    var b = s.querySelector("#gc-retry");
    if (b) b.addEventListener("click", function () { googlePanel().catch(function () {}); });
  }

  // ---- render --------------------------------------------------------------
  var SCOPE_LABEL = {
    "https://www.googleapis.com/auth/gmail.readonly": "Read mail",
    "https://www.googleapis.com/auth/calendar.readonly": "Calendar · read-only",
    "https://www.googleapis.com/auth/calendar": "Calendar · read and write",
    "https://www.googleapis.com/auth/contacts.readonly": "Contacts · read-only",
  };

  function chip(text, color) {
    return '<span class="gc-chip" style="--gcc:' + color + '"><i></i>' + E(text) + "</span>";
  }

  function safetyNote() {
    return '<div class="gc-note">' + SHIELD_SVG +
      "<span><b>Read-only Gmail</b> — sending is impossible by authorization design. " +
      "Hermes can draft text for you; only you can send it.</span></div>";
  }

  function render(grid, st) {
    GW.lastSt = st;
    if (st.connected) { renderConnected(grid, st); return; }
    renderDisconnected(grid, st);
  }

  // ---- connected -----------------------------------------------------------
  function renderConnected(grid, st) {
    var scopes = st.scopes || [];
    var chips = "";
    scopes.forEach(function (sc) {
      var lbl = SCOPE_LABEL[sc];
      if (!lbl) {
        if (/openid|userinfo/.test(sc)) return;
        lbl = String(sc).split("/").pop();
      }
      chips += '<span class="gc-scope">' + CHECK_SVG + E(lbl) + "</span>";
    });
    var miss = "";
    (st.missing_features || []).forEach(function (m) {
      miss += '<div class="gc-miss">' + E(m) + "</div>";
    });
    // a grant made before C51 also holds read/write calendar: say so, and ask
    // for a reconnect rather than calling it read-only
    var wide = (st.scope_excess || []).length > 0;
    // C21: the token file says "connected"; the last refresh may disagree
    var dead = st.needs_reauth === true;
    var rfail = /^refresh_failed:/.test(String(st.reason || ""));
    var rcode = rfail ? plain(String(st.reason).slice(15)) : "";
    var rwhen = t12(st.refresh_failed_at);
    if (rwhen) rwhen = (/,/.test(rwhen) ? ", " : " at ") + rwhen;
    var html =
      '<div class="gc-row" style="margin-top:4px">' +
      (dead ? chip("Reconnect needed", "var(--bad)")
       : wide ? chip("Connected · wider than read-only", "var(--warn)")
            : chip("Connected · read-only", "var(--faint)")) +
      (st.email ? '<span class="gc-tiny" style="margin-top:0">' + E(st.email) + "</span>" : "") +
      "</div>" +
      '<div class="gc-scopes">' + chips + "</div>" +
      (dead ? '<div class="gc-err">Google no longer accepts this sign-in (' + E(rcode) +
        E(rwhen) + "): it was revoked, or it expired. Your calendar is not reaching " +
        "Hermes. Disconnect, then connect again.</div>"
       : rfail ? '<div class="gc-tiny">The last token refresh failed (' + E(rcode) +
        E(rwhen) + "). It is retried every 5 minutes.</div>" : "") +
      (wide ? '<div class="gc-err">This grant is older and wider than Hermes asks for ' +
        "today: it can also change your calendar. Disconnect, then connect again to " +
        "narrow it to read-only.</div>" : "") +
      safetyNote() +
      (miss ? '<div class="gc-band">Not granted<span class="gc-rule"></span></div>' + miss : "") +
      '<div class="gc-btnrow"><button class="ghost" id="gc-disc">Disconnect</button>' +
      (dead ? "" : '<span class="gc-tiny" style="margin-top:0">Token refreshes itself from here.</span>') +
      "</div>";
    var s = mount(grid, html, st.checked_at ? "checked " + t12(st.checked_at) : "");
    if (!s) return;
    var b = s.querySelector("#gc-disc");
    if (b) b.addEventListener("click", async function () {
      var okgo = true;
      try { if (typeof confirm === "function") okgo = confirm("Disconnect Google? The grant is revoked with Google and the local token is deleted."); } catch (e) {}
      if (!okgo) return;
      hold();
      b.disabled = true; b.textContent = "Disconnecting…";
      var j = null;
      try { j = await jpost("/api/google/disconnect", {}); } catch (e) { j = { ok: false, error: "network" }; }
      if (!j || j.ok === false) {
        // still connected: say why, beside the button that asked
        b.disabled = false; b.textContent = "Disconnect";
        giveBack(s);
        var row = b.parentNode;
        var old = s.querySelector("#gc-derr");
        if (old && old.remove) old.remove();
        var p = doc().createElement("div");
        p.id = "gc-derr"; p.className = "gc-err";
        p.setAttribute("role", "alert");
        p.textContent = "Not disconnected: " + errText(j).replace(/^The dashboard/, "the dashboard");
        if (row && row.parentNode) row.parentNode.insertBefore(p, row.nextSibling);
        return;
      }
      GW.open = false; GW.step = 1; GW.authUrl = ""; GW.err = "";
      googlePanel().catch(function () {});
    });
  }

  // ---- disconnected + wizard ------------------------------------------------
  function stepShell(n, title, state, bodyHtml) {
    var cls = state === "on" ? " gc-on" : (state === "done" ? " gc-done" : "");
    var dot = state === "done" ? CHECK_SVG : String(n);
    return '<div class="gc-step' + cls + '" data-step="' + n + '">' +
      '<div class="gc-shead"><span class="gc-dot">' + dot + "</span>" + E(title) + "</div>" +
      (state === "on" ? '<div class="gc-sbody">' + bodyHtml + "</div>" : "") +
      "</div>";
  }

  function renderDisconnected(grid, st) {
    if (!GW.open) {
      var intro =
        '<div class="gc-row" style="margin-top:4px">' + chip("Not connected", "var(--faint)") + "</div>" +
        '<div class="gc-lede">Connect read-only Gmail, Calendar and Contacts so Hermes can ' +
        "read your mail and keep the agenda fresh. Replies it drafts are text for you to " +
        "send yourself.</div>" +
        safetyNote() +
        '<div class="gc-btnrow"><button class="primary" id="gc-go">Connect Google</button></div>';
      var s0 = mount(grid, intro, "");
      if (!s0) return;
      var go = s0.querySelector("#gc-go");
      if (go) go.addEventListener("click", function () {
        GW.open = true;
        GW.err = "";
        GW.step = st.awaiting_code ? 3 : (st.has_client_secret ? 2 : 1);
        render(grid, GW.lastSt || st);
      });
      return;
    }

    var step = GW.step;
    var s1state = step === 1 ? "on" : (st.has_client_secret ? "done" : "todo");
    var s2state = step === 2 ? "on" : (step > 2 ? "done" : "todo");
    var s3state = step === 3 ? "on" : "todo";

    var body1 =
      "In <a href=\"https://console.cloud.google.com/apis/credentials\" target=\"_blank\" rel=\"noopener\">Google Cloud Console</a>: " +
      "enable the <b>Gmail API</b>, <b>Google Calendar API</b> and <b>People API</b>, create an " +
      "<b>OAuth client ID</b> of type <b>Desktop app</b>, download its JSON, then paste the file’s contents here. " +
      "It is stored only on this Mac (~/.hermes, private permissions) and never shown again." +
      '<textarea class="gc-ta" id="gc-secret" spellcheck="false" autocomplete="off" ' +
      'placeholder=\'{ "installed": { "client_id": "…", … } }\'></textarea>' +
      '<div class="gc-btnrow"><button class="primary" id="gc-save">Save client file</button></div>' +
      (GW.err && step === 1 ? '<div class="gc-err" role="alert">' + E(GW.err) + "</div>" : "");

    var body2 =
      "Open Google’s consent page in your browser and approve the three read items. " +
      "Hermes asks only for <b>read-only</b> mail, calendar and contacts — nothing that can send or change anything." +
      '<div class="gc-btnrow"><button class="primary" id="gc-consent">Open Google consent ' + OPEN_SVG + "</button></div>" +
      (GW.err && step === 2 ? '<div class="gc-err" role="alert">' + E(GW.err) + "</div>" : "");

    var body3 =
      "After you approve, the browser tries to load <b>http://localhost:1</b> and fails — " +
      "<b>that’s expected</b>. Copy the entire address from the address bar and paste it here." +
      '<input class="gc-in" id="gc-code" spellcheck="false" autocomplete="off" ' +
      'placeholder="http://localhost:1/?code=…" />' +
      '<div class="gc-btnrow"><button class="primary" id="gc-finish">Finish connection</button>' +
      '<button class="ghost" id="gc-back">Get a fresh link</button>' +
      // the address of the consent page, for a browser that did not open
      (GW.authUrl ? '<button class="ghost" id="gc-copy">Copy link</button></div>' +
        '<div class="gc-url" id="gc-urlbox">' + E(GW.authUrl) + "</div>" : "</div>") +
      (GW.err && step === 3 ? '<div class="gc-err" role="alert">' + E(GW.err) + "</div>" : "");

    var html =
      '<div class="gc-row" style="margin-top:4px">' +
      chip(step === 3 ? "Awaiting code" : "Not connected", step === 3 ? "var(--warn)" : "var(--faint)") +
      "</div>" +
      safetyNote() +
      stepShell(1, "Paste the OAuth client file", s1state, body1) +
      stepShell(2, "Approve in your browser", s2state, body2) +
      stepShell(3, "Paste the redirect URL", s3state, body3) +
      '<div class="gc-btnrow"><button class="ghost" id="gc-cancel">Cancel</button></div>';

    var s = mount(grid, html, "step " + step + " of 3");
    if (!s) return;
    var active = s.querySelector('.gc-step.gc-on .gc-sbody');
    slideIn(active);

    var cancel = s.querySelector("#gc-cancel");
    if (cancel) cancel.addEventListener("click", function () {
      GW.open = false; GW.err = "";
      render(grid, GW.lastSt || st);
    });

    var save = s.querySelector("#gc-save");
    if (save) save.addEventListener("click", async function () {
      var ta = s.querySelector("#gc-secret");
      var txt = ta && typeof ta.value === "string" ? ta.value.trim() : "";
      // checked here, nothing sent: say it under the button and leave the paste alone
      var no = function (t) {
        var old = active.querySelector(".gc-err"), p = doc().createElement("div");
        if (old && old.parentNode) old.parentNode.removeChild(old);
        p.className = "gc-err"; p.setAttribute("role", "alert"); p.textContent = t;
        active.appendChild(p);
        GW.err = "";
      };
      if (!txt) { no("Paste the JSON file contents first."); return; }
      var parsed = null;
      try { parsed = JSON.parse(txt); } catch (e) {
        no("That paste isn’t valid JSON — copy the whole file, from { to }."); return;
      }
      hold();
      save.disabled = true; save.textContent = "Saving…";
      var j;
      try { j = await jpost("/api/google/client_secret", { json: parsed }); }
      catch (e) { j = { ok: false, error: "network" }; }
      if (ta) ta.value = "";                       // never keep the secret around
      if (j && j.ok) {
        GW.err = ""; GW.step = 2;
        googlePanel().catch(function () {});       // refetch: has_client_secret flips
      } else {
        GW.err = errText(j);
        render(grid, st);
      }
    });

    var consent = s.querySelector("#gc-consent");
    if (consent) consent.addEventListener("click", async function () {
      hold();
      consent.disabled = true; consent.textContent = "Preparing…";
      var j;
      // POST: it rewrites the PKCE pending file (R2-48)
      try { j = await jpost("/api/google/auth_url", {}); }
      catch (e) { j = { ok: false, error: "network" }; }
      if (j && j.ok && j.auth_url) {
        GW.authUrl = j.auth_url; GW.err = ""; GW.step = 3;
        try { if (typeof window.open === "function") window.open(j.auth_url); } catch (e) {}
        render(grid, st);
      } else {
        GW.err = errText(j);
        if (j && j.error === "no_client_secret") GW.step = 1;
        render(grid, st);
      }
    });

    var copy = s.querySelector("#gc-copy");
    if (copy) copy.addEventListener("click", function () {
      var said = function (t) {
        copy.textContent = t;
        setTimeout(function () { try { copy.textContent = "Copy link"; } catch (e) {} }, 1400);
      };
      copyText(GW.authUrl || "").then(function (ok) { said(ok ? "Copied" : "Could not copy"); });
    });

    var back = s.querySelector("#gc-back");
    if (back) back.addEventListener("click", function () {
      GW.step = 2; GW.err = ""; GW.authUrl = "";
      render(grid, st);
    });

    var finish = s.querySelector("#gc-finish");
    if (finish) finish.addEventListener("click", async function () {
      var inp = s.querySelector("#gc-code");
      var code = inp && typeof inp.value === "string" ? inp.value.trim() : "";
      if (!code) { GW.err = "Paste the redirected URL (or the code) first."; render(grid, st); return; }
      hold();
      finish.disabled = true; finish.textContent = "Connecting…";
      var j;
      try { j = await jpost("/api/google/auth_code", { code: code }); }
      catch (e) { j = { ok: false, error: "network" }; }
      if (j && j.ok && j.connected) {
        GW.open = false; GW.step = 1; GW.authUrl = ""; GW.err = "";
        googlePanel().catch(function () {});
      } else {
        GW.err = errText(j);
        if (j && (j.error === "no_pending" || j.error === "state_mismatch")) {
          GW.step = 2; GW.authUrl = "";
        }
        render(grid, st);
        // what was typed is still there to correct or send again
        var again = doc().getElementById("gc-code");
        if (again) again.value = code;
      }
    });
  }
})();
