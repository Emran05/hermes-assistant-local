// aux_hfhub.js — the Hugging Face search: find an MLX model on the Hub, see
// whether it runs on THIS Mac, and add it to the model menu (2026-11-12).
//
// window.hermesHF = { v:1, open(), mount(host?), idFromInput(s), verdictWord(v) }
//
// A card in Settings › Models (#sec-models), mounted directly into that
// panel's .set-body right after the models table — never #view-mind (the
// relocator would file it under System & Data). It is the second half of that
// card's "Find another model": joined to it, and shown only while it is open
// (aux_advisor.js sync() keeps `hidden` and puts its last line, "How this is
// worked out", in [data-adv-slot]). Without that module it stands on its own.
// The model menu gets a "Browse Hugging Face…" row that calls open(), which
// opens the fold.
//
// Every request is a same-origin /api route (aux_hfhub.py); nothing in the
// page talks to huggingface.co. Nothing is fetched until the owner types a
// query, presses "Most downloaded", or pastes a repo link. Hub strings reach
// the page already reduced to ids, numbers and dates, and are escaped here
// again with index.html's esc(). The only outbound link is
// https://huggingface.co/<validated id>, opened inside the click.
// Adding asks confirm() first; "Add and download" also starts the pull, whose
// progress the model menu already shows. Switching stays in the model menu
// (an uncensored model asks for the acknowledgement there).
(function () {
  "use strict";
  var W = window;
  if (W.__auxHFHub) return;
  W.__auxHFHub = true;

  var CARD_ID = "mind-extra-hfhub", CSS_ID = "hfx-css", PANEL_ID = "sec-models";
  var ID_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,94}[A-Za-z0-9])?\/[A-Za-z0-9](?:[A-Za-z0-9._-]{0,94}[A-Za-z0-9])?$/;
  var URL_RE = /^(?:https?:\/\/)?(?:www\.)?huggingface\.co\/([^\/?#\s]+\/[^\/?#\s]+)/i;
  var DEBOUNCE_MS = 450;

  var S = {
    q: "", label: "", results: null, loading: false, err: "",
    open: {}, insp: {}, busy: {}, msg: {}, seq: 0, timer: null, n: 0, ids: {},
    held: null,      // {id, act}: the details' button that waits for its focus
    again: false     // the heading holds the focus of a Retry that is searching
  };

  function D() { return W.document; }
  function E(s) {
    if (typeof W.esc === "function") return W.esc(s);
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function HA() {
    var a = W.HermesAnim;
    return a && typeof a.enter === "function" ? a : null;
  }

  // ---- pure helpers (the unit suite drives these) -------------------------
  function idFromInput(s) {
    s = String(s == null ? "" : s).trim();
    var m = s.match(URL_RE);
    if (m) s = m[1];
    return (ID_RE.test(s) && s.indexOf("..") < 0 && s.indexOf("--") < 0) ? s : null;
  }
  function verdictWord(v) {
    return v === "ok" ? "Runs on this Mac" : v === "warn" ? "Runs on this Mac, with caveats"
      : v === "no" ? "Can’t run here" : "";
  }
  function num(n) {
    if (typeof n !== "number" || !isFinite(n)) return "";
    if (n >= 1e6) return (Math.round(n / 1e5) / 10) + "M";
    if (n >= 1e3) return (Math.round(n / 1e2) / 10) + "k";
    return String(n);
  }
  function gb(x) {
    return (typeof x === "number" && isFinite(x) && x > 0) ? ("~" + (Math.round(x * 10) / 10) + " GB") : "";
  }
  function day(iso) {
    if (typeof iso !== "string") return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    var o = { month: "short", day: "numeric" };
    if (d.getFullYear() !== new Date().getFullYear()) o.year = "numeric";
    try { return d.toLocaleDateString("en-US", o); }
    catch (e) { return iso.slice(0, 10); }
  }
  // an error in words the owner can read: a raw exception name in it is said
  // as what it means
  function plain(x, other) {
    var t = String(x == null ? "" : x).trim().replace(/\[Errno \d+\] /g, "");
    return t.replace(/(^|[\s(:])(\w*(?:Error|Exception|Timeout|Expired))\b(?:: [^)]*)?/, function (m, pre, n) {
      return pre + (/Timeout|Expired/i.test(n) ? "timed out" : /^(?:URL|Connection|SSL|gai)/.test(n) ? "no connection" : "not available");
    }) || other;
  }
  // ...and for an action that failed: "not available" alone would say nothing
  function reason(x, other) { var t = plain(x, ""); return t && !/^(internal: .*|not available)$/.test(t) ? t : other; }
  function hubUrl(id) {
    return idFromInput(id) === id ? "https://huggingface.co/" + id : null;
  }
  function rowKey(id) {
    if (!S.ids[id]) S.ids[id] = "hfx-d-" + (++S.n);
    return S.ids[id];
  }

  // ---- network (same-origin only) ----------------------------------------
  function headers(json) {
    var h = { "Accept": "application/json" };
    if (json) h["Content-Type"] = "application/json";
    if (typeof W.hermesNonce === "string" && W.hermesNonce) h["X-Hermes-Nonce"] = W.hermesNonce;
    return h;
  }
  async function jreq(url, body) {
    try {
      var r = await W.fetch(url, body === undefined
        ? { credentials: "same-origin", headers: headers(false) }
        : { method: "POST", credentials: "same-origin", headers: headers(true), body: JSON.stringify(body) });
      var d = null;
      try { d = await r.json(); } catch (e) { d = null; }
      return { ok: r.ok && !!d && d.ok !== false, status: r.status, data: d || {} };
    } catch (e) {
      return { ok: false, status: 0, data: { error: "the dashboard did not answer" } };
    }
  }

  // ---- search --------------------------------------------------------------
  async function runSearch(q, label) {
    var seq = ++S.seq;
    S.loading = true; S.err = ""; S.q = q; S.label = label || "";
    paint();
    var r = await jreq("/api/models/hf/search?q=" + encodeURIComponent(q) + "&limit=30");
    if (seq !== S.seq) return;
    S.loading = false;
    if (!r.ok) { S.err = reason(r.data && r.data.error, "the dashboard hit an error"); S.results = []; }
    else S.results = Array.isArray(r.data.results) ? r.data.results : [];
    paint();
  }
  // a repo id or link: show that one repo and check it
  function showRepo(id, q) {
    S.seq++;
    S.loading = false; S.err = ""; S.q = q; S.label = "";
    S.results = [{ id: id, direct: true }];
    S.open = {}; S.open[id] = true;
    paint();
    inspect(id);
  }
  function stopTimer() { if (S.timer) { clearTimeout(S.timer); S.timer = null; } }
  // `now`: Enter, a paste or a pick. Typing waits for a pause, an id typed by
  // hand included: every letter after the slash makes another id that looks whole
  function onQuery(raw, now) {
    stopTimer();
    var q = String(raw || "").trim();
    if (!q) { S.seq++; S.results = null; S.loading = false; S.err = ""; paint(); return; }
    var id = q.indexOf("/") > 0 ? idFromInput(q) : null;
    function go() { S.timer = null; if (id) showRepo(id, q); else runSearch(q); }
    if (now) go();
    else S.timer = setTimeout(go, DEBOUNCE_MS);
  }

  // ---- inspect / import ----------------------------------------------------
  // `say` is what the owner reads once the details are back: the re-check after
  // a refused add keeps its reason
  async function inspect(id, fresh, say) {
    if (S.busy[id] === "inspect") return;
    S.busy[id] = "inspect";
    tell(id);
    paintRow(id);
    var r = await jreq("/api/models/hf/inspect?id=" + encodeURIComponent(id) + (fresh ? "&fresh=1" : ""));
    delete S.busy[id];
    if (say) tell(id, say, "bad");
    S.insp[id] = r.ok ? r.data : { error: reason(r.data && r.data.error, "the dashboard hit an error") };
    paintRow(id);
  }
  // the last word on a repo. A failure also goes to the card above: closed, its
  // "Find another model" line is all that is left of this one.
  function tell(id, text, kind) {
    if (text) S.msg[id] = [text, kind]; else delete S.msg[id];
    var adv = W.hermesAdvisor;
    if (adv && typeof adv.failed === "function") adv.failed("hf:" + id, kind === "bad" ? id.split("/").pop() + ": " + text : "");
  }
  function ask(text) {
    try { return typeof W.confirm === "function" ? !!W.confirm(text) : false; } catch (e) { return false; }
  }
  async function addModel(id, download) {
    var it = S.insp[id];
    if (!it || it.error || it.verdict === "no" || S.busy[id]) return;
    var f = it.facts || {};
    var lines = [(it.in_roster ? "Update the settings of " : "Add ") + id +
      (it.in_roster ? " in the model menu?" : " to the model menu?"), ""];
    if (!it.curated) lines.push("Not curated: nobody has checked this build. It runs only MLX weights " +
      "from the repo, never its code, and stays “unverified until drilled”.");
    if (f.uncensored) lines.push("Uncensored: its refusals were removed — the approval gate is the only " +
      "brake. Switching to it asks you to acknowledge that once.");
    if (download) lines.push("", "Download " + (gb(f.download_gb) || "the weights") + " now." +
      (f.machine_gb && f.ram_gb ? " It needs about " + f.ram_gb + " GB of memory; this Mac has " +
        f.machine_gb + " GB." : ""));
    if (!ask(lines.join("\n"))) return;
    S.busy[id] = download ? "download" : "add";
    tell(id);
    paintRow(id);
    var body = { id: id, confirm: true, download: !!download };
    if (typeof it.sha === "string") body.sha = it.sha;
    var r = await jreq("/api/models/hf/import", body);
    delete S.busy[id];
    var d = r.data || {};
    if (!r.ok) {
      if (d.stale) { await inspect(id, true, "Not added: the repo changed since you looked. Read the details again."); return; }
      tell(id, reason(d.error, "Not added: the dashboard hit an error."), "bad");
    } else {
      it.in_roster = true;
      var dl = d.download;
      if (download && dl && dl.ok === false) {
        tell(id, "Added to the model menu, but the download did not start: " + reason(dl.error, "the dashboard hit an error") + ".", "bad");
      } else if (download) {
        tell(id, "Added. Downloading " + (gb(f.download_gb) || "") + " — progress shows in the model menu; switch to it there when it is done.", "ok");
      } else {
        tell(id, (d.updated ? "Updated. " : "Added. ") + "Download it and switch to it from the model menu.", "ok");
      }
      (S.results || []).forEach(function (x) { if (x.id === id) x.in_roster = true; });
      try { if (typeof W.loadModels === "function") W.loadModels(); } catch (e) {}
    }
    paintRow(id);
  }
  function openHub(id) {
    var u = hubUrl(id);
    if (!u) return;
    try { W.open(u, "_blank", "noopener"); } catch (e) {}
  }

  // ---- rendering -----------------------------------------------------------
  function chip(text, cls) { return '<span class="hfx-chip' + (cls ? " " + cls : "") + '">' + E(text) + "</span>"; }
  function rowHead(x) {
    var parts = x.id.split("/");
    var meta = [];
    if (typeof x.downloads === "number") meta.push(num(x.downloads) + " downloads");
    if (typeof x.likes === "number" && x.likes > 0) meta.push(num(x.likes) + " likes");
    if (x.updated) meta.push("updated " + day(x.updated));
    var chips = "";
    if (x.bits) chips += chip(x.bits + "-bit");
    if (x.vision) chips += chip("images");
    if (x.uncensored) chips += chip("Uncensored", "warn");
    if (x.gated) chips += chip("gated", "bad");
    if (x.curated) chips += chip("curated", "ok");
    if (x.in_roster) chips += chip("in your menu", "ok");
    return '<span class="hfx-nm"><span class="hfx-org">' + E(parts[0]) + "/</span>" + E(parts[1] || "") + "</span>" +
      (meta.length ? '<span class="hfx-meta">' + E(meta.join(" · ")) + "</span>" : "") +
      (chips ? '<span class="hfx-chips">' + chips + "</span>" : "");
  }
  function list(items, cls) {
    if (!items || !items.length) return "";
    return '<ul class="hfx-l ' + cls + '">' + items.map(function (t) { return "<li>" + E(t) + "</li>"; }).join("") + "</ul>";
  }
  // what a failed read looks like on every card: muted words, a quiet Retry
  function failHTML(what, why, how, id) {
    why = String(why).replace(/^could not reach Hugging Face \(([^()]+)\)$/, "$1");
    return '<div class="hfx-fail"><span role="status">' + E(what + ": " + why) + "</span>" +
      '<button type="button" class="ghost" data-hfx="' + how + '"' + (id ? ' data-id="' + E(id) + '"' : "") + ">Retry</button></div>";
  }
  function msgHTML(id) {
    var m = S.msg[id];
    return m ? '<p class="hfx-msg ' + E(m[1]) + '" role="' + (m[1] === "bad" ? "alert" : "status") + '">' + E(m[0]) + "</p>" : "";
  }
  function detailHTML(id) {
    if (S.busy[id] === "inspect") return '<p class="hfx-wait">Checking the repo on Hugging Face…</p>';
    var it = S.insp[id];
    if (!it) return "";
    if (it.error) return failHTML("Could not check this repo", it.error, "retry", id) + msgHTML(id);
    var f = it.facts || {};
    var v = it.verdict;
    var dl = [];
    function fact(k, val) { if (val) dl.push("<div><dt>" + E(k) + "</dt><dd>" + E(val) + "</dd></div>"); }
    fact("Download", gb(f.download_gb) + (f.files ? " · " + f.files + " files" : ""));
    fact("Memory", f.ram_gb ? "~" + f.ram_gb + " GB" + (f.machine_gb ? " · this Mac has " + f.machine_gb + " GB" : "") +
      (f.fit === "tight" ? " · tight" : f.fit === "no" ? " · too big" : "") : "");
    fact("Context", f.ctx ? (f.ctx >= 1000 ? Math.round(f.ctx / 1024) + "k" : f.ctx) + " tokens" : "");
    if (v !== "no") fact("Runtime", f.backend === "mlx_vlm" ? "mlx-vlm" : f.backend === "mlx_lm" ? "mlx-lm fallback" : "");
    fact("Model type", f.model_type || "");
    fact("Precision", f.bits ? f.bits + "-bit" : (f.model_type ? "full precision" : ""));
    fact("Images", f.model_type ? (f.vision ? "yes" : "no (text-only)") : "");
    fact("Thinking", f.model_type ? (f.thinking ? "can think · starts off" : "no switch") : "");
    fact("License", f.license || (f.model_type ? "not stated" : ""));
    fact("Updated", day(f.updated));
    fact("Commit", typeof it.sha === "string" ? it.sha.slice(0, 7) : "");
    var acts = "";
    var busy = S.busy[id];
    if (v !== "no") {
      if (it.in_roster && it.curated) {
        acts += '<button type="button" data-hfx="menu">Open the model menu</button>';
      } else {
        acts += '<button type="button" class="primary" data-hfx="add-dl" data-id="' + E(id) + '"' + (busy ? " disabled" : "") + ">" +
          (busy === "download" ? "Adding…" : (it.in_roster ? "Update and download" : "Add and download") +
            (f.download_gb ? " · " + gb(f.download_gb) : "")) + "</button>";
        acts += '<button type="button" data-hfx="add" data-id="' + E(id) + '"' + (busy ? " disabled" : "") + ">" +
          (busy === "add" ? "Adding…" : (it.in_roster ? "Update its settings" : "Add to model menu")) + "</button>";
      }
    }
    acts += '<button type="button" class="ghost" data-hfx="hub" data-id="' + E(id) + '">View on Hugging Face</button>';
    var alts = "";
    if (it.alternatives && it.alternatives.length) {
      alts = '<p class="hfx-sub">MLX builds of this model</p><ul class="hfx-alts">' +
        it.alternatives.map(function (x) {
          return '<li><button type="button" class="hfx-alt" data-hfx="pick" data-id="' + E(x.id) + '">' + rowHead(x) + "</button></li>";
        }).join("") + "</ul>";
    }
    return '<p class="hfx-verdict ' + E(v) + '"><span class="hfx-dot" aria-hidden="true"></span>' + E(verdictWord(v)) + "</p>" +
      list(it.blocks, "bad") + list(it.warns, "warn") +
      (dl.length ? '<dl class="hfx-facts">' + dl.join("") + "</dl>" : "") +
      list(it.notes, "note") +
      '<div class="hfx-acts">' + acts + "</div>" +
      msgHTML(id) + alts;
  }
  function itemHTML(x) {
    var open = !!S.open[x.id], did = rowKey(x.id);
    return '<li class="hfx-item" data-id="' + E(x.id) + '">' +
      '<button type="button" class="hfx-row" data-hfx="toggle" data-id="' + E(x.id) + '" aria-expanded="' + (open ? "true" : "false") +
      '" aria-controls="' + did + '">' + rowHead(x) +
      '<svg class="hfx-chev" viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg></button>' +
      '<div class="hfx-det" id="' + did + '"' + (open ? "" : " hidden") + ">" + (open ? detailHTML(x.id) : "") + "</div></li>";
  }
  function resultsHTML() {
    if (S.loading) return '<p class="hfx-wait" role="status">Searching Hugging Face…</p>';
    if (S.err) return failHTML("Could not search Hugging Face", S.err, "again");
    if (S.results === null) return "";
    if (!S.results.length) return '<p class="hfx-wait" role="status">No MLX chat models match “' + E(S.q) + "”.</p>";
    return (S.label ? '<p class="hfx-sub">' + E(S.label) + "</p>" : "") +
      '<ul class="hfx-res-l">' + S.results.map(itemHTML).join("") + "</ul>";
  }
  function cardHTML() {
    return '<div class="hfx"><h2>Search Hugging Face</h2>' +
      '<p class="hfx-lede">MLX builds only. Each one is checked against this Mac before you can add it, and nothing downloads until you click.</p>' +
      '<div class="hfx-bar"><input type="search" class="hfx-q" placeholder="Model name or huggingface.co link" ' +
      'aria-label="Search Hugging Face for MLX models" autocomplete="off" spellcheck="false" maxlength="200">' +
      '<button type="button" data-hfx="popular">Most downloaded</button></div>' +
      '<div class="hfx-res" aria-live="polite">' + resultsHTML() + '</div></div><div data-adv-slot="how"></div>';
  }

  function card() { var d = D(); return d && d.getElementById(CARD_ID); }
  function paint() {
    var el = card();
    var res = el && el.querySelector(".hfx-res");
    if (!res) return;
    var a = D().activeElement, h = el.querySelector("h2");
    // the repaint takes the pressed button away (Retry, an MLX build): the new
    // Retry or the one repo's row gets the focus, else the card's heading, which
    // hands it on if the search it waits for fails again
    var had = !!(a && a !== res && res.contains(a)) || (S.again && a === h);
    res.innerHTML = resultsHTML();
    S.again = had && S.loading;
    if (!had) return;
    var to = res.querySelector('[data-hfx="again"]') || (a !== h && res.querySelector(".hfx-row")) || h;
    if (to === h) h.setAttribute("tabindex", "-1");
    if (to !== a) try { to.focus({ preventScroll: true }); } catch (e) {}
  }
  function paintRow(id) {
    var el = card();
    if (!el) return;
    var items = el.querySelectorAll(".hfx-item");
    for (var i = 0; i < items.length; i++) {
      if (items[i].getAttribute("data-id") !== id) continue;
      var det = items[i].querySelector(".hfx-det");
      var btn = items[i].querySelector(".hfx-row");
      var open = !!S.open[id];
      if (btn) btn.setAttribute("aria-expanded", open ? "true" : "false");
      if (!det) continue;
      // the repaint replaces the buttons in the details: the focused one gets
      // the focus back, else (gone, or held while a request runs) its row does
      var a = D().activeElement, act = a && det.contains(a) && a.getAttribute ? a.getAttribute("data-hfx") : null;
      var held = a === btn && S.held && S.held.id === id ? S.held.act : null;
      det.hidden = !open; det.innerHTML = open ? detailHTML(id) : "";
      if (act === null && !held) continue;
      var to = det.querySelector('[data-hfx="' + (act || held) + '"]');
      if (!to || to.disabled || !open) { S.held = S.busy[id] ? { id: id, act: act || held } : null; to = btn; }
      else S.held = null;
      try { to.focus({ preventScroll: true }); } catch (e) {}
    }
  }

  function onClick(e) {
    var b = e.target && e.target.closest ? e.target.closest("[data-hfx]") : null;
    if (!b) return;
    var act = b.getAttribute("data-hfx"), id = b.getAttribute("data-id");
    if (act === "popular") { var inp = card().querySelector(".hfx-q"); if (inp) inp.value = ""; stopTimer(); runSearch("", "Most downloaded MLX chat models"); return; }
    if (act === "again") { runSearch(S.q, S.label); return; }
    if (act === "menu") { openMenu(); return; }
    if (!id || idFromInput(id) !== id) return;
    if (act === "toggle") {
      S.open[id] = !S.open[id];
      paintRow(id);
      if (S.open[id] && !S.insp[id] && !S.busy[id]) inspect(id);
      else if (S.open[id]) {
        var a = HA(), det = b.parentNode && b.parentNode.querySelector(".hfx-det");
        if (a && det) try { a.enter(det, "fade"); } catch (x) {}
      }
    } else if (act === "retry") inspect(id, true);
    else if (act === "add") addModel(id, false);
    else if (act === "add-dl") addModel(id, true);
    else if (act === "hub") openHub(id);
    else if (act === "pick") {
      var q = card().querySelector(".hfx-q");
      if (q) q.value = id;
      onQuery(id, true);
    }
  }
  function openMenu() {
    try {
      var pill = D().getElementById("model-pill"), menu = D().getElementById("model-menu");
      if (pill && menu && menu.hidden) pill.click();
    } catch (e) {}
  }

  function ensureCSS() {
    var d = D();
    if (!d || d.getElementById(CSS_ID)) return;
    var s = d.createElement("style");
    s.id = CSS_ID;
    s.textContent = css();
    (d.head || d.documentElement).appendChild(s);
  }
  function css() {
    var C = "#" + CARD_ID;
    return [
      // unslop pass (2026-12-21): 4px grid, 16px/1.5 icons, weights 400/500
      C + "[hidden]{display:none}",
      C + " .hfx{padding:16px 16px 20px 40px;font-size:13px;line-height:20px;color:var(--ink);min-width:0}",
      C + " .hfx *{box-sizing:border-box}",
      C + " .hfx>h2{margin:0;font-size:13px;font-weight:500;line-height:20px;letter-spacing:0;color:var(--ink)}",
      C + " .hfx-lede{margin:0 0 12px;font-size:12px;line-height:16px;color:var(--muted)}",
      C + " .hfx-bar{display:flex;gap:8px;flex-wrap:wrap}",
      C + " .hfx-res:not(:empty){margin-top:12px}",
      // the system field and button: 32px, radius 8, padding 4px 12px
      C + " .hfx-q{flex:1 1 220px;min-width:0;min-height:32px;padding:4px 12px;border-radius:var(--radius-sm);font-size:13px;" +
        "border:1px solid var(--field-edge);background:var(--field);color:var(--ink);font:inherit}",
      C + " .hfx-res-l," + C + " .hfx-alts{list-style:none;margin:0;padding:0}",
      C + " .hfx-item{border-top:1px solid var(--hairline)}",
      C + " .hfx-item:first-child{border-top:0}",
      C + " .hfx-row," + C + " .hfx-alt{all:unset;box-sizing:border-box;display:grid;grid-template-columns:minmax(0,1fr) auto;" +
        "gap:4px 12px;width:100%;min-height:44px;padding:8px;cursor:pointer;border-radius:var(--radius-sm);" +
        "transition-property:background-color;transition-duration:150ms;transition-timing-function:var(--ease-out,ease-out)}",
      C + " .hfx-row:hover," + C + " .hfx-alt:hover{background:var(--chip)}",
      C + " .hfx-row:focus-visible," + C + " .hfx-alt:focus-visible{outline:2px solid var(--iris);outline-offset:2px}",
      C + " .hfx-nm{grid-column:1;font-weight:500;overflow-wrap:anywhere}",
      C + " .hfx-org{font-weight:400;color:var(--muted)}",
      C + " .hfx-meta{grid-column:1;font-size:12px;line-height:16px;color:var(--muted);font-variant-numeric:tabular-nums}",
      C + " .hfx-chips{grid-column:1;display:flex;flex-wrap:wrap;gap:4px;margin-top:2px}",
      C + " .hfx-chev{grid-column:2;grid-row:1/span 3;align-self:center;width:16px;height:16px;fill:none;stroke:var(--muted);" +
        "stroke-width:1.5;transition-property:rotate;transition-duration:180ms;transition-timing-function:var(--ease-out,ease-out)}",
      C + " .hfx-row[aria-expanded=true] .hfx-chev{rotate:180deg}",
      // the system tag: 20px, radius 6, 12px/500 on --chip. "curated" and "in
      // your menu" are routine facts that name a thing (--ink), never a status
      // hue; only a caution (Uncensored) or a block (gated) is coloured, in the
      // palette's text shades
      C + " .hfx-chip{display:inline-flex;align-items:center;box-sizing:border-box;min-height:20px;padding:2px 8px;border-radius:6px;font-size:12px;" +
        "font-weight:500;line-height:16px;color:var(--muted);border:0;background:var(--chip)}",
      C + " .hfx-chip.ok{color:var(--ink);background:var(--chip)}",
      C + " .hfx-chip.warn{color:var(--warn-ink);background:color-mix(in srgb,var(--warn) 12%,transparent)}",
      C + " .hfx-chip.bad{color:var(--bad-ink);background:color-mix(in srgb,var(--bad) 12%,transparent)}",
      C + " .hfx-det{padding:4px 8px 16px}",
      C + " .hfx-verdict{display:flex;align-items:center;gap:8px;margin:4px 0 8px;font-weight:500}",
      // a 6px dot: runs fine is routine (muted); a caveat or a refusal is coloured
      C + " .hfx-dot{width:6px;height:6px;border-radius:50%;background:var(--muted);flex:0 0 auto}",
      C + " .hfx-verdict.ok .hfx-dot{background:var(--muted)}",
      C + " .hfx-verdict.warn .hfx-dot{background:var(--warn)}",
      C + " .hfx-verdict.no .hfx-dot{background:var(--bad)}",
      C + " .hfx-l{margin:0 0 12px;padding-left:16px}",
      C + " .hfx-l li{margin:4px 0;max-width:72ch}",
      C + " .hfx-l.bad{color:var(--bad-ink)}",
      C + " .hfx-l.warn{color:var(--warn-ink)}",
      C + " .hfx-l.note{color:var(--muted);font-size:12px;line-height:16px}",
      C + " .hfx-facts{display:grid;grid-template-columns:repeat(auto-fill,minmax(152px,1fr));gap:8px 16px;margin:0 0 12px}",
      C + " .hfx-facts dt{font-size:12px;line-height:16px;font-weight:400;color:var(--muted)}",
      C + " .hfx-facts dd{margin:0;font-weight:400;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}",
      C + " .hfx-acts{display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 0}",
      C + " .hfx-bar button," + C + " .hfx-acts button{position:relative;min-height:32px;padding:4px 12px;border-radius:8px;font-size:13px;line-height:20px;font-weight:500}",
      // 40px targets without a 40px button
      C + " .hfx-bar button::after," + C + " .hfx-acts button::after{content:\"\";position:absolute;inset:-5px 0}",
      C + " .hfx-msg{max-width:72ch;margin:12px 0 0;font-weight:500}",
      C + " .hfx-msg.ok{color:var(--ink)}",
      C + " .hfx-msg.bad{color:var(--bad-ink)}",
      C + " .hfx-fail{display:flex;align-items:center;gap:12px;min-height:32px;color:var(--muted)}",
      C + " .hfx-fail span{min-width:0;overflow-wrap:anywhere}",
      // the heading takes the focus when the control that had it is gone
      C + " h2:focus{outline:none}" + C + " h2:focus-visible{outline:2px solid var(--iris);outline-offset:2px;border-radius:4px}",
      C + " .hfx-wait{color:var(--muted)}",
      C + " .hfx-sub{margin:16px 0 4px;font-size:13px;font-weight:500;color:var(--ink)}"
    ].join("\n");
  }

  var wired = false;
  function mount(host) {
    var d = D();
    if (!d) return null;
    ensureCSS();
    var body = host || null;
    if (!body) {
      var panel = d.getElementById(PANEL_ID);
      if (!panel) return null;          // wait for the next mindExtras() pass
      body = panel.querySelector(".set-body") || panel;
    }
    var el = card();
    if (!el) {
      el = d.createElement("section");
      el.id = CARD_ID;
      el.className = "card glass set-legacy";
      el.style.order = "-1";
      el.setAttribute("aria-label", "Search Hugging Face");   // its name in the settings search
      el.innerHTML = cardHTML();
      var adv = d.getElementById("mind-extra-advisor");
      if (adv && adv.parentNode === body) body.insertBefore(el, adv.nextSibling);
      else body.insertBefore(el, body.firstChild);
      wired = false;
      if (typeof W.hermesCardStays === "function") W.hermesCardStays(el, body);
    } else if (el.parentNode !== body) {
      try {
        var adv2 = d.getElementById("mind-extra-advisor");
        if (adv2 && adv2.parentNode === body) body.insertBefore(el, adv2.nextSibling);
        else body.insertBefore(el, body.firstChild);
      } catch (e) {}
    }
    if (!wired) {
      wired = true;
      el.addEventListener("click", onClick);
      var inp = el.querySelector(".hfx-q");
      if (inp) {
        inp.value = S.q;
        inp.addEventListener("input", function (e) { onQuery(inp.value, /^insertFrom(Paste|Drop)/.test(e.inputType)); });
        inp.addEventListener("keydown", function (e) {
          if (e.key === "Enter" && !e.repeat) { e.preventDefault(); onQuery(inp.value, true); }
        });
      }
    }
    var adv3 = W.hermesAdvisor;
    if (adv3 && typeof adv3.sync === "function") adv3.sync();
    return el;
  }
  function focusSearch(el) {
    var inp = el && el.querySelector(".hfx-q");
    if (inp) try { inp.focus({ preventScroll: true }); } catch (e) { try { inp.focus(); } catch (x) {} }
  }
  function open(tries) {
    tries = tries || 0;
    if (!tries) {
      try { if (typeof W.closeModelMenu === "function") W.closeModelMenu(); } catch (e) {}
      try { if (typeof W.setView === "function") W.setView("mind"); } catch (e) {}
      try { if (typeof W.settingsEnsureShell === "function") W.settingsEnsureShell(); } catch (e) {}
      // it is behind "Find another model": the shell opens that, goes to this
      // card and keeps it there while the cards above it are still being drawn
      try { if (typeof W.settingsShow === "function") W.settingsShow("models", CARD_ID); } catch (e) {}
    }
    var el = mount();
    if (!el) {
      // the Settings shell builds its panels lazily: try again for ~1 s
      if (tries < 6) setTimeout(function () { open(tries + 1); }, 160);
      return false;
    }
    try { if (W.hermesAdvisor && typeof W.hermesAdvisor.openFold === "function") W.hermesAdvisor.openFold(); } catch (e) {}
    focusSearch(el);
    // closing the model menu hands focus back to its pill when its exit
    // animation ends, after this call: take it back unless the owner has
    // since moved to another field of their own
    [260, 650].forEach(function (ms) {
      setTimeout(function () {
        var d = D(), a = d && d.activeElement, menu = d && d.getElementById("model-menu");
        // card(), not `el`: opening Settings re-renders the panel and
        // mindExtras() mounts a fresh card a moment later
        if (!a || a === d.body || a.id === "model-pill" || (menu && menu.contains(a))) focusSearch(card());
      }, ms);
    });
    return true;
  }

  W.hermesHF = { v: 1, open: open, mount: mount, idFromInput: idFromInput, verdictWord: verdictWord,
                 _st: S, _detailHTML: detailHTML, _itemHTML: itemHTML, _add: addModel, _inspect: inspect };

  var prev = W.mindExtras;
  W.mindExtras = async function () {
    var before = null;
    try { before = typeof prev === "function" ? prev() : null; } catch (e) {}
    await Promise.all([before, (async function () { return mount(); })()].map(function (p) { return Promise.resolve(p).catch(function () {}); }));
    // the page's own chain cleared it and nothing put it back
    try { if (D() && !D().getElementById(CARD_ID)) mount(); } catch (e) {}
  };
})();
