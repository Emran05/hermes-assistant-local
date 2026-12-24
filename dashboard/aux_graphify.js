// aux_graphify.js — Settings/Mind card for the code knowledge-graph memory layer
// (backend: aux_graphify.py). Shows graph stats + hub ("god") nodes and a live
// query box (/api/graph/query) so you can traverse the repo graph from the
// dashboard instead of grepping. Chains window.mindExtras exactly like
// aux_youmodel.js; the settings relocator re-homes #mind-extra-graphify.
// Design laws: no emoji (bespoke line SVG), esc() on every interpolation.
(function () {
  "use strict";
  if (typeof window === "undefined") return;

  function D() { return (typeof document !== "undefined") ? document : null; }
  function E(s) { return (typeof esc === "function") ? esc(s) : String(s == null ? "" : s); }

  var GLYPH =
    '<svg class="gfyic" viewBox="0 0 24 24" width="16" height="16" fill="none" ' +
    'stroke="currentColor" stroke-width="1.5" style="flex:0 0 auto">' +
    '<circle cx="6" cy="6" r="2.4"/>' +
    '<circle cx="18" cy="7" r="2.4"/>' +
    '<circle cx="12" cy="17" r="2.4"/>' +
    '<path d="M7.6 7.4 10.6 15M16.4 8.6 13.4 15M8 6.4h8"/></svg>';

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

  // one number format on the surface: thousands separators (2,794)
  function num(n) {
    var v = Number(n);
    return (n == null || n === "" || !isFinite(v)) ? String(n == null ? "" : n) : v.toLocaleString("en-US");
  }

  function shortFile(f) { f = String(f || ""); return f.length > 42 ? "…" + f.slice(-41) : f; }

  function renderStats(s) {
    // only an answer that says so means "no graph"; anything else was not read
    if (!s || s.unreadable === true || (s.available !== false && s.ok !== true)) {
      return '<div class="gfy-empty gfy-fail" role="status">Could not load the code graph' +
        '<button type="button" class="ghost" data-gfy-retry>Retry</button></div>';
    }
    if (s.available === false) {
      return '<div class="gfy-empty">No graph yet — build it:<br>' +
        '<code>~/.hermes/graphify-venv/bin/graphify update .</code></div>';
    }
    var gods = (s.god_nodes || []).slice(0, 6).map(function (n) {
      return '<li><span class="gfy-lbl">' + E(n.label || n.id) + '</span>' +
        '<span class="gfy-deg">' + E(num(n.degree)) + '</span>' +
        '<span class="gfy-f">' + E(shortFile(n.file)) + '</span></li>';
    }).join("");
    return '<div class="gfy-stats">' +
      '<div class="gfy-stat"><b>' + E(num(s.nodes)) + '</b><span>Nodes</span></div>' +
      '<div class="gfy-stat"><b>' + E(num(s.edges)) + '</b><span>Edges</span></div>' +
      '<div class="gfy-stat"><b>' + E(num(s.communities)) + '</b><span>Communities</span></div>' +
      '</div><div class="gfy-h">Hub nodes</div><ul class="gfy-gods">' + gods + '</ul>';
  }

  function renderMatches(r) {
    if (!r || r.ok === false || r.available === false)
      return '<div class="gfy-empty">' + (r && r.available === false && r.unreadable !== true
        ? "Graph unavailable." : "Could not load the code graph") + "</div>";
    var m = r.matches || [];
    if (!m.length) return '<div class="gfy-empty">No matches for “' + E(r.query || "") + '”.</div>';
    return m.map(function (x) {
      var neigh = (x.neighbors || []).slice(0, 8).map(function (nb) {
        return '<span class="gfy-chip" title="' + E(nb.relation) + " · " + E(nb.file || "") + '">' +
          E(nb.label) + '</span>';
      }).join("");
      return '<div class="gfy-match"><div class="gfy-mh">' +
        '<span class="gfy-lbl">' + E(x.label || x.id) + '</span>' +
        '<span class="gfy-f">' + E(shortFile(x.file)) + (x.location ? " · " + E(x.location) : "") + '</span></div>' +
        (neigh ? '<div class="gfy-neigh">' + neigh + '</div>' : '') + '</div>';
    }).join("");
  }

  function CSS() {
    return '<style>' +
      // 32px to the eye, 40px to the pointer (the border is outside the inset)
      '#mind-extra-graphify button{position:relative}#mind-extra-graphify button::after{content:"";position:absolute;inset:-5px 0}' +
      '#mind-extra-graphify .gfy-stats{display:flex;gap:32px;margin:0 0 16px}' +
      '#mind-extra-graphify .gfy-stat{display:flex;flex-direction:column;gap:4px}' +
      '#mind-extra-graphify .gfy-stat b{font-size:28px;font-weight:500;letter-spacing:0;line-height:32px;font-variant-numeric:tabular-nums}' +
      '#mind-extra-graphify .gfy-stat span{font-size:12px;line-height:16px;color:var(--muted)}' +
      '#mind-extra-graphify .gfy-h,#mind-extra-graphify .gfy-qh{font-size:13px;line-height:20px;font-weight:500;color:var(--ink);margin:16px 0 8px}' +
      '#mind-extra-graphify .gfy-gods{list-style:none;margin:0;padding:0;font-size:13px}' +
      // name, file, then the degree: 12px mono in one right-aligned column
      '#mind-extra-graphify .gfy-gods li{display:grid;grid-template-columns:minmax(0,200px) minmax(0,1fr) 48px;align-items:center;gap:12px;min-height:32px;box-sizing:border-box;padding:4px 0;border-bottom:1px solid var(--hairline)}' +
      '#mind-extra-graphify .gfy-gods li:last-child{border-bottom:none}' +
      '#mind-extra-graphify .gfy-gods .gfy-lbl{grid-column:1;grid-row:1}' +
      '#mind-extra-graphify .gfy-gods .gfy-f{grid-column:2;grid-row:1}' +
      '#mind-extra-graphify .gfy-gods .gfy-deg{grid-column:3;grid-row:1}' +
      '#mind-extra-graphify .gfy-lbl{font-weight:500;line-height:20px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '#mind-extra-graphify .gfy-deg{font-family:var(--mono);font-size:12px;line-height:16px;color:var(--muted);font-variant-numeric:tabular-nums;text-align:right}' +
      '#mind-extra-graphify .gfy-f{font-size:12px;line-height:16px;color:var(--faint);font-family:var(--mono);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '#mind-extra-graphify .gfy-q{display:flex;gap:8px;margin-top:8px}' +
      '#mind-extra-graphify .gfy-q input{flex:1;min-width:0;font-size:13px}' +
      '#mind-extra-graphify .gfy-match{padding:8px 0;border-bottom:1px solid var(--hairline)}' +
      '#mind-extra-graphify .gfy-match:last-child{border-bottom:none}' +
      '#mind-extra-graphify .gfy-mh{display:flex;justify-content:space-between;gap:8px;align-items:baseline}' +
      '#mind-extra-graphify .gfy-neigh{margin-top:8px;display:flex;flex-wrap:wrap;gap:4px}' +
      '#mind-extra-graphify .gfy-chip{font-size:12px;font-weight:500;line-height:16px;padding:2px 8px;border-radius:var(--radius-xs);background:var(--chip);color:var(--muted)}' +
      '#mind-extra-graphify .gfy-empty{font-size:13px;line-height:20px;color:var(--muted);padding:8px 0}' +
      '#mind-extra-graphify .gfy-fail{display:flex;align-items:center;gap:8px}' +
      '#mind-extra-graphify .gfy-empty code{font-family:var(--mono);font-size:12px}' +
      '#mind-extra-graphify .gfy-res{margin-top:8px}' +
      '</style>';
  }

  // The question and its answer outlive a redraw of the card. Only the newest
  // question may answer: a slow one coming back late used to replace the result
  // of the question asked after it. It is written into the card on the page now:
  // opening Settings again builds a new one (expand.js removes the old), which
  // was left on "Searching…" while the answer went to the card that is gone.
  var asked = "", answer = "", seq = 0;

  function show(html) {
    answer = html;
    var res = D().querySelector("#mind-extra-graphify .gfy-res");
    if (res) res.innerHTML = html;
  }

  async function runQuery(host) {
    var input = host.querySelector(".gfy-q input");
    if (!input) return;
    var q = (input.value || "").trim(), mine = ++seq, html;
    if (!q) { show(""); return; }
    show('<div class="gfy-empty">Searching…</div>');
    try {
      html = renderMatches(await (await fetch("/api/graph/query?q=" + encodeURIComponent(q))).json());
    } catch (e) { html = '<div class="gfy-empty">The dashboard did not answer</div>'; }
    if (mine === seq) show(html);
  }

  async function graphPanel() {
    var doc = D();
    if (!doc) return;
    var host = doc.getElementById("view-mind");
    if (!host) return;
    var stats = null;
    try { stats = await (await fetch("/api/graph/stats")).json(); } catch (e) {}
    var old = doc.getElementById("mind-extra-graphify");
    var typing = !!old && doc.activeElement === old.querySelector(".gfy-q input");
    var s = old || doc.createElement("section");
    s.className = "card glass";
    s.id = "mind-extra-graphify";
    s.innerHTML = CSS() +
      '<h2 style="display:flex;align-items:center;gap:8px">' + GLYPH +
      'Code graph <span style="font-weight:400;color:var(--muted);font-size:12px">· memory layer</span></h2>' +
      // <h2> + .body is the card convention: .body carries the padding (V02)
      '<div class="body">' +
      '<div class="gfy-body">' + renderStats(stats) + '</div>' +
      '<div class="gfy-qh">Ask the graph</div>' +
      '<div class="gfy-q"><input type="text" placeholder="Function, file or symbol" autocomplete="off" value="' + E(asked) + '">' +
      '<button type="button">Explain</button></div><div class="gfy-res">' + answer + '</div></div>';
    if (!old) host.appendChild(s);
    var btn = s.querySelector(".gfy-q button");
    var inp = s.querySelector(".gfy-q input");
    var retry = s.querySelector("[data-gfy-retry]");
    if (retry) retry.onclick = function () {
      retry.disabled = true;
      graphPanel().catch(function () {}).then(function () { refocus(s, "[data-gfy-retry]"); });
    };
    if (btn) btn.onclick = function () { runQuery(s); };
    if (inp && typing) { inp.focus({ preventScroll: true }); try { inp.setSelectionRange(asked.length, asked.length); } catch (e) {} }
    if (inp) inp.oninput = function () { asked = inp.value; };
    if (inp) inp.onkeydown = function (e) {
      if (e.key !== "Enter") return;
      e.preventDefault();
      if (!e.repeat) runQuery(s);          // a held key is one question
    };
  }

  var prev = window.mindExtras;
  window.mindExtras = async function () {
    if (typeof prev === "function") { try { await prev(); } catch (e) {} }
    try { await graphPanel(); } catch (e) {}
  };
})();
