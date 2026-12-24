// t_agent_rail_real.js — the Agent page's layout, measured in a real browser
// (companion to the unit suite tools/tests/unit/t_agent_rail_collapse.js,
// which pins the logic; only a layout engine can say how wide a row is).
//
// The owner's three complaints, as geometry:
//   * the Flight Recorder in the Record rail cut each target to 3-4
//     characters ("terminal ech…") and ran its header off the rail edge,
//     icon outdented past the filter row;
//   * the left sidebar's last conversation was sliced under the TOOLS heading;
//   * the chat (max 860px, centred) was narrower than the page.
// Asserted here, in light and dark, at 1600 and 1330 CSS px (and at a
// ~122% page zoom): every visible recorder row is two lines in the
// rail with its target at least ~60% of the rail's inner width; the header's
// right edge is inside the card and its icon lines up with the filter row;
// nothing below the conversation list overlaps it (Tools collapsed or open);
// .chatcol's left/right edges equal the page strip's (±1px); a wide card keeps
// the one-line row; real Enter/Space on a group header toggle it with focus
// staying put, through the rail's own 3 s poll; an owner's expand fades rows
// in through the real Motion runtime, and nothing does under reduced motion.
// Since the conversations live in the app's one sidebar (2026-12-21) also: the
// page strip never collides or wraps at any page width, the panel docks at one
// line that the CSS and the script agree on, and an open overlay, the focus and
// the chosen tab survive the sidebar moving the page across that line. Since
// the page round the conversation was rebuilt: no card round it, one 720px
// column for messages and composer, the panel closed until it is asked for and
// remembered, its glyphs in one column and its words in the next.
//
//   * Hermetic: the REAL dashboard/index.html and its aux files are served
//     from a 127.0.0.1 server this file starts; every /api/* answer is a
//     fixture (fetch is stubbed in the page, and the server answers /api/*
//     itself); every request for any other origin is failed by the DevTools
//     Fetch domain before it leaves the browser. No dashboard, no model.
//   * Needs, and SKIPs without (never fails for lack of them): a Chromium
//     (HERMES_CHROME, or the one Playwright installs), node 22+ (a global
//     WebSocket) and the vendored Motion file.
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const cp = require("child_process");

const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const DASH = path.join(REPO, "dashboard");

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log("  ok   " + name); }
  else { fail++; console.log("  FAIL " + name + (extra === undefined ? "" : "  <- " + (typeof extra === "string" ? extra : JSON.stringify(extra)))); }
}
function skipAll(why) { console.log("SKIP " + why); console.log("TESTS 0 passed 0 failed"); process.exit(0); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
  if (process.env.HERMES_CHROME) return fs.existsSync(process.env.HERMES_CHROME) ? process.env.HERMES_CHROME : null;
  const roots = [path.join(os.homedir(), "Library", "Caches", "ms-playwright"), path.join(os.homedir(), ".cache", "ms-playwright")];
  const cands = [];
  roots.forEach((root) => {
    let names = [];
    try { names = fs.readdirSync(root); } catch (e) { return; }
    names.sort().reverse().forEach((n) => {
      const dir = path.join(root, n);
      if (/^chromium_headless_shell-/.test(n)) {
        try { fs.readdirSync(dir).forEach((s) => cands.push(path.join(dir, s, "chrome-headless-shell"))); } catch (e) {}
      } else if (/^chromium-/.test(n)) {
        try {
          fs.readdirSync(dir).forEach((s) => {
            cands.push(path.join(dir, s, "Chromium.app", "Contents", "MacOS", "Chromium"));
            cands.push(path.join(dir, s, "chrome"));
          });
        } catch (e) {}
      }
    });
  });
  return cands.find((c) => fs.existsSync(c)) || null;
}

// ---- fixtures: rows like the owner's rail, a long conversation list --------
// The rail shows today's steps, and the fixture's are up to an hour or more old:
// the browser is given a zone where it is about noon, so midnight never cuts them
{ const off = 12 - new Date().getUTCHours();   // Etc/GMT-5 is five hours AHEAD
  process.env.TZ = "Etc/GMT" + (off ? (off > 0 ? "-" : "+") + Math.abs(off) : ""); }
const NOW = Math.floor(Date.now() / 1000);
function A(id, tool, target, kind, rev, ago, extra) {
  return Object.assign({ id: id, tool: tool, target: target, kind: kind, status: "done", reversible: rev, source: "agent", ts: NOW - ago }, extra || {});
}
const ACTIONS = [
  A(40, "clarify", "", "agent", "n/a", 60),
  A(39, "terminal", "echo \"hello from the agent\" > /tmp/hermes-check.txt", "shell", "no", 120),
  A(38, "terminal", "echo $PATH | tr ':' '\\n' | head", "shell", "no", 122),
  A(37, "terminal", "echo done && ls -la ~/Documents", "shell", "no", 124),
  A(36, "terminal", "echo $HOME", "shell", "no", 126),
  A(35, "terminal", "echo test > /tmp/a.txt", "shell", "no", 128),
  A(34, "terminal", "echo 1 2 3", "shell", "no", 130),
  A(33, "terminal", "curl -s http://127.0.0.1:7788/api/version", "shell", "no", 132),
  A(32, "write_file", "/Users/you/Documents/notes/meeting-2026-10-27.md", "write", "yes", 600),
  A(31, "terminal", "echo again", "shell", "no", 1380),
  A(30, "terminal", "echo and again", "shell", "no", 1385),
  A(29, "patch", "/Users/you/HermesAssistant/dashboard/aux_recorder.js", "write", "partial", 2400),
  A(28, "session_search", "what did we decide about the lease", "agent", "no", 2500),
  // long tool names in runs, with a chip and a span that crosses units: the header
  // must keep its x5 / x3 however long the name is
  A(58, "browser_click", "button#go-0", "other", "no", 4 * 3600), A(57, "browser_click", "button#go-1", "other", "no", 4 * 3600 + 60),
  A(56, "browser_click", "button#go-2", "other", "no", 4 * 3600 + 120), A(55, "browser_click", "button#go-3", "other", "no", 4 * 3600 + 180),
  A(54, "browser_click", "button#go-4", "other", "no", 4 * 3600 + 240),
  A(53, "browser_snapshot", "page 0", "other", "n/a", 5 * 3600), A(52, "browser_snapshot", "page 1", "other", "n/a", 5 * 3600 + 1200),
  A(51, "browser_snapshot", "page 2", "other", "n/a", 7 * 3600),
  A(27, "web_search", "weather in Boston this weekend", "net", "n/a", 50 * 86400),
  A(26, "web_search", "Ryan Routh sentencing", "net", "n/a", 50 * 86400 + 30),
  A(25, "web_extract", "", "net", "n/a", 50 * 86400 + 60),
  A(24, "terminal", "curl -s https://example.com/feed.xml | head -40", "shell", "no", 52 * 86400),
  A(23, "terminal", "ls -la /Users/you/Projects", "shell", "no", 52 * 86400 + 4),
  A(22, "terminal", "curl -I https://example.org", "shell", "no", 52 * 86400 + 8),
  A(21, "search_files", "/Users/you/Projects/hermes-assistant-local/dashboard", "read", "n/a", 52 * 86400 + 20),
  A(20, "write_file", "/tmp/x.txt", "write", "yes", 52 * 86400 + 40, { status: "undone" })
];
const SESSIONS = [];
for (let i = 0; i < 40; i++) SESSIONS.push({ id: "chat-" + i, title: ["Weather this weekend in Boston", "Draft the lease reply", "What changed in the recorder", "Plan my day"][i % 4] + " " + (i + 1), pinned: i < 2 });
const FIX = {
  "/api/recorder": { ok: true, recorder_ok: true, checkpoints_enabled: true, actions: ACTIONS, counts: { reversible: 2, undone: 1 } },
  "/api/recorder/retention": { ok: true, retain_days: 90, min_days: 14, total: 21 },
  "/api/onboarding/state": { ok: true, done: true, onboarded: true },
  "/api/sessions": { sessions: SESSIONS, total: 40 },
  "/api/actions": { actions: [{ label: "Plan my day", prompt: "x" }, { label: "Summarise my inbox", prompt: "x" }, { label: "What's on my calendar", prompt: "x" }, { label: "Catch me up on news", prompt: "x" }, { label: "Check the system", prompt: "x" }] }
};
function shim() {
  return `<script>
(function(){
  var q = new URLSearchParams(location.search);
  try { localStorage.clear(); localStorage.setItem("hermes_view","agent"); localStorage.setItem("hermes_theme", q.get("theme") || "dark");
    if (q.get("panel") !== "closed") localStorage.setItem("hermes_panel", '{"open":true}'); } catch (e) {}
  var F = ${JSON.stringify(FIX)};
  window.fetch = function (u) {
    var p = String(u).replace(/^https?:\\/\\/[^/]+/, "").split("?")[0];
    var body = Object.prototype.hasOwnProperty.call(F, p) ? F[p] : { ok: true };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));
  };
})();
</script>`;
}
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "application/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json" };
function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = req.url.split("?")[0];
      if (p === "/") p = "/index.html";
      if (p.indexOf("/api/") === 0) { res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify(FIX[p] || { ok: true })); }
      const f = path.join(DASH, p.replace(/^\/+/, ""));
      if (f.indexOf(DASH + path.sep) !== 0 || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
      let body = fs.readFileSync(f);
      if (p === "/index.html") body = Buffer.from(String(body).replace("<head>", "<head>" + shim()));
      res.writeHead(200, { "Content-Type": TYPES[path.extname(p)] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(body);
    });
    srv.listen(0, "127.0.0.1", () => resolve(srv));
  });
}

// ---- DevTools protocol, minimal ---------------------------------------------
async function openBrowser(chrome) {
  const port = 9300 + Math.floor(Math.random() * 600);
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), "hermes-agentrail-chrome-"));
  const args = ["--no-sandbox", "--disable-gpu", "--no-first-run", "--hide-scrollbars", "--disable-background-networking",
    "--disable-component-update", "--disable-sync", "--disable-default-apps", "--disable-extensions", "--metrics-recording-only",
    "--remote-debugging-port=" + port, "--user-data-dir=" + prof, "--window-size=1600,1000"];
  if (!/headless_shell|chrome-headless-shell/.test(chrome)) args.unshift("--headless=new");
  const proc = cp.spawn(chrome, args.concat(["about:blank"]), { stdio: "ignore" });
  let targets = null;
  for (let i = 0; i < 60 && !targets; i++) {
    try { const t = await (await fetch("http://127.0.0.1:" + port + "/json")).json(); if (t.length) targets = t; } catch (e) {}
    if (!targets) await sleep(200);
  }
  if (!targets) { try { proc.kill(); } catch (e) {} throw new Error("Chromium did not open its debugging port"); }
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.addEventListener("open", r); ws.addEventListener("error", j); });
  let id = 0; const pend = {}; const handlers = [];
  ws.addEventListener("message", (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id]; }
    else if (d.method) handlers.forEach((h) => h(d));
  });
  const send = (method, params) => new Promise((r) => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
  return {
    send, onEvent: (h) => handlers.push(h),
    close: () => { try { ws.close(); } catch (e) {} try { proc.kill(); } catch (e) {} try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) {} }
  };
}
async function evalJSON(B, expr) {
  const r = await B.send("Runtime.evaluate", { expression: "(async function(){ return JSON.stringify(await (" + expr + ")); })()", awaitPromise: true, returnByValue: true });
  const v = r.result && r.result.result && r.result.result.value;
  if (v === undefined) throw new Error("evaluate failed: " + JSON.stringify(r.result && (r.result.exceptionDetails || r.result)).slice(0, 400));
  return JSON.parse(v);
}
async function key(B, k) {
  const code = k === " " ? "Space" : k;
  const vk = k === " " ? 32 : 13;
  await B.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: code, windowsVirtualKeyCode: vk, text: k === "Enter" ? "\r" : " " });
  await B.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: code, windowsVirtualKeyCode: vk });
}
async function load(B, base, o) {
  const z = o.zoom || 1;
  await B.send("Emulation.setDeviceMetricsOverride", { width: Math.round(o.w / z), height: Math.round(o.h / z), deviceScaleFactor: z, mobile: false });
  await B.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: o.theme }, { name: "prefers-reduced-motion", value: o.reduce ? "reduce" : "no-preference" }] });
  await B.send("Page.navigate", { url: base + "/?theme=" + o.theme + (o.panel ? "&panel=" + o.panel : "") });
  const t0 = Date.now();
  while (Date.now() - t0 < 20000) {
    await sleep(250);
    let ok = false;
    try { ok = await evalJSON(B, "" + (o.panel ? "" : "document.querySelectorAll('#agent-rail #rec-list .rec-row').length > 3 && ") + "!!document.querySelector('#agent-stream .chatcol') && document.querySelectorAll('#cs-convos .cs-item').length > 10"); } catch (e) {}
    if (ok) { await sleep(500); return true; }
  }
  return false;
}

// everything measured in the page, in one place
const GEOM = `(function(){
  function R(e){ if(!e) return null; var b = e.getBoundingClientRect(); return {l:b.left, r:b.right, t:b.top, b:b.bottom, w:b.width, h:b.height}; }
  function shown(e){ return !!e && e.getClientRects().length > 0; }
  document.getElementById("ag-deepbtn").classList.add("show");     // there are dialogues
  var rail = document.getElementById("agent-rail"), cs = rail && getComputedStyle(rail);
  var card = document.getElementById("recorder-card"), h2 = card && card.querySelector("h2");
  var cc = getComputedStyle(document.querySelector("#agent-stream .chat"));
  var o = {
    card3: [cc.borderTopWidth, cc.borderRadius, cc.boxShadow, cc.backgroundColor],
    theme: document.documentElement.getAttribute("data-theme"),
    bar: R(document.getElementById("agent-bar")), foot2: R(document.getElementById("agent-hero")), btn: R(document.getElementById("ag-railbtn")),
    msgs: R(document.getElementById("msgs")), composer: R(document.querySelector("#agent-stream .composer")), chatcol: R(document.querySelector("#agent-stream .chatcol")),
    rail: R(rail), railInner: rail ? rail.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) : 0,
    card: R(card), h2: R(h2), h2over: h2 ? h2.scrollWidth - h2.clientWidth : 99,
    icon: R(h2 && h2.querySelector(".ic")), count: R(document.getElementById("rec-count")),
    filters: R(document.querySelector("#rec-filters .rec-fchip")),
    // the panel's two columns: every glyph's left edge, every word's
    glyphs: ["#recorder-card h2 .ic", "#rec-list .rec-row .rec-ic", "#agent-hero .sig", "#ag-deepbtn .ic"].map(function (q) { return [q, (R([].find.call(document.querySelectorAll(q), shown)) || {}).l]; }),
    words: ["#recorder-card .rec-htitle", "#rec-list .rec-daylbl", "#rec-list .rec-row .rec-tool", "#ag-s1", "#ag-tick", "#ag-deepbtn-t"].map(function (q) { return [q, (R([].find.call(document.querySelectorAll(q), shown)) || {}).l]; }),
    docOverflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    rows: [].filter.call(document.querySelectorAll("#rec-list .rec-row"), shown).map(function (r) {
      var t = r.querySelector(".rec-tgt"), n = r.querySelector(".rec-tool");
      return { id: r.getAttribute("data-id"), display: getComputedStyle(r).display, row: R(r),
        tgt: shown(t) ? R(t) : null, tool: R(n), toolCut: n.scrollWidth > n.clientWidth + 1 };
    }),
    convos: R(document.getElementById("cs-convos")),
    below: ["cs-tools-hd", "cs-tools", "cs-ai-hd", "cs-ai"].map(function (id) { var e = document.getElementById(id); return { id: id, r: shown(e) ? R(e) : null }; }),
    side: R(document.querySelector("header #agent-side")), foot: R(document.getElementById("model-pill")),
    card2: R(document.querySelector("#agent-stream .chat")), tabs: R(document.querySelector("#agent-rail .railtabs"))
  };
  return o;
})()`;

function layoutChecks(label, g) {
  check(label + ": the page is in the " + g.theme + " theme it asked for", !!g.theme);
  // E — the strip, the conversation right under it with no card round it, and
  // the panel's tabs and its button in the strip's row
  check(label + ": the strip is one 52px row at the top; the conversation starts right under it, with no edge, corner, shadow or ground of its own",
    g.bar.t === 0 && g.bar.h === 52 && Math.abs(g.card2.t - 52) <= 1 && /^0px(,0px)*$/.test(g.card3.slice(0, 2).join()) && g.card3[2] === "none" && g.card3[3] === "rgba(0, 0, 0, 0)", [g.bar, g.card2, g.card3]);
  check(label + ": the panel's tabs and its button are in the same row, on its line (y=26)", [g.tabs, g.btn].every((b) => Math.abs((b.t + b.b) / 2 - 26) <= 0.5 && b.t >= 2 && b.b <= 52), [g.tabs, g.btn]);
  check(label + ": .chatcol's left and right edges are the strip's (±1px)",
    Math.abs(g.bar.l - g.chatcol.l) <= 1 && Math.abs(g.bar.r - g.chatcol.r) <= 1, { bar: [g.bar.l, g.bar.r], chatcol: [g.chatcol.l, g.chatcol.r] });
  check(label + ": the composer is 720px wide, or all but 16px of a narrower page, in the middle of it",
    Math.abs(g.composer.w - Math.min(720, g.chatcol.w - 16)) <= 1 && Math.abs((g.composer.l + g.composer.r) - (g.chatcol.l + g.chatcol.r)) <= 2, [g.composer, g.chatcol]);
  check(label + ": the panel is a column beside it, to the window's bottom, with what the assistant does now at its foot", g.rail.l >= g.chatcol.r && g.foot2.b <= g.rail.b && g.foot2.t >= g.card.t, [g.rail, g.chatcol, g.foot2]);
  const one = (list) => list.every((x) => x[1] !== undefined && Math.abs(x[1] - list[0][1]) <= 1);
  check(label + ": every line of the panel has its glyph in one column", one(g.glyphs), g.glyphs);
  check(label + ": ...and its words in the next, 24px on", one(g.words) && Math.abs(g.words[0][1] - g.glyphs[0][1] - 24) <= 1, g.words);
  check(label + ": no horizontal page scroll", g.docOverflowX <= 0, g.docOverflowX);
  // A — two lines in the rail, targets get the width
  const withT = g.rows.filter((r) => r.tgt);
  check(label + ": (setup) the rail shows recorder rows with targets", withT.length >= 4, g.rows.length);
  check(label + ": every visible row in the rail is the two-line grid", g.rows.every((r) => r.display === "grid"), g.rows.map((r) => r.display));
  check(label + ": each target sits on its own line, under the name", withT.every((r) => r.tgt.t >= r.tool.b - 2 && Math.abs(r.tgt.l - r.tool.l) <= 1),
    withT.map((r) => [r.id, Math.round(r.tool.l), Math.round(r.tgt.l), Math.round(r.tool.b), Math.round(r.tgt.t)]));
  const minFrac = Math.min.apply(null, withT.map((r) => r.tgt.w / g.railInner));
  check(label + ": no target is narrower than 60% of the rail's inner width (was 3-4 characters)", minFrac >= 0.6,
    { minFrac: +minFrac.toFixed(3), railInner: g.railInner, widths: withT.map((r) => Math.round(r.tgt.w)) });
  check(label + ": no tool name is cut", g.rows.every((r) => !r.toolCut), g.rows.filter((r) => r.toolCut).map((r) => r.id));
  check(label + ": every row stays inside the card", g.rows.every((r) => r.row.l >= g.card.l - 0.5 && r.row.r <= g.card.r + 0.5));
  // B — the header
  check(label + ": the header does not overflow (title + count fit, or the count wraps)", g.h2over <= 0, g.h2over);
  check(label + ": the header's right edge (and the count's) is inside the card", g.h2.r <= g.card.r + 0.5 && g.count.r <= g.card.r + 0.5, { h2: g.h2.r, count: g.count.r, card: g.card.r });
  check(label + ": the header icon lines up with the filter row (not outdented)", Math.abs(g.icon.l - g.filters.l) <= 1 && g.icon.l >= g.card.l, { icon: g.icon.l, filters: g.filters.l, card: g.card.l });
  // D — the sidebar
  if (g.convos && g.convos.h) {
    const below = g.below.filter((x) => x.r);
    check(label + ": nothing below the conversation list overlaps it", below.length >= 3 && below.every((x) => x.r.t >= g.convos.b - 0.5),
      { convosBottom: g.convos.b, below: below.map((x) => [x.id, x.r.t]) });
    check(label + ": the list keeps its floor (>= 160px)", g.convos.h >= 160, g.convos.h);
    check(label + ": everything in the slot ends above the model row", below.every((x) => x.r.b <= g.side.b + 0.5) && g.side.b <= g.foot.t + 0.5, below.map((x) => [x.id, x.r.b, g.side.b, g.foot.t]));
  }
}

(async function main() {
  console.log("The Agent page's strip, column, panel and sidebar, in headless Chromium (the real index.html)");
  if (typeof WebSocket === "undefined") skipAll("this node has no global WebSocket (needs 22+)");
  if (!fs.existsSync(path.join(DASH, "vendor", "motion", "motion-14.6.0.min.js"))) skipAll("the vendored Motion file is not present");
  const chrome = findChrome();
  if (!chrome) skipAll("no Chromium found (set HERMES_CHROME, or `playwright install chromium`)");
  console.log("  (chromium: " + path.basename(path.dirname(chrome)) + ")");
  const srv = await serve();
  const base = "http://127.0.0.1:" + srv.address().port;
  const B = await openBrowser(chrome);
  const blocked = [];
  try {
    await B.send("Page.enable"); await B.send("Runtime.enable");
    // hermetic: anything not for our loopback server fails inside the browser
    await B.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
    B.onEvent((ev) => {
      if (ev.method !== "Fetch.requestPaused") return;
      const u = ev.params.request.url;
      if (u.indexOf(base + "/") === 0 || /^(data|blob|about):/.test(u)) B.send("Fetch.continueRequest", { requestId: ev.params.requestId });
      else { blocked.push(u); B.send("Fetch.failRequest", { requestId: ev.params.requestId, errorReason: "BlockedByClient" }); }
    });

    for (const [w, theme] of [[1600, "dark"], [1330, "dark"], [1600, "light"], [1330, "light"]]) {
      const label = w + " " + theme;
      console.log("[" + label + "]");
      const ok = await load(B, base, { w: w, h: 1000, theme: theme });
      check(label + ": the Agent page loaded with the recorder in the rail", ok);
      if (!ok) continue;
      const g = await evalJSON(B, GEOM);
      check(label + ": the theme is " + theme, g.theme === theme, g.theme);
      layoutChecks(label, g);
      // Tools open too: still nothing over the list
      await evalJSON(B, "(function(){ var b = document.getElementById('cs-tools-hd'); if (b.getAttribute('aria-expanded') !== 'true') b.click(); return true; })()");
      await sleep(250);
      const g2 = await evalJSON(B, GEOM);
      const below = g2.below.filter((x) => x.r);
      check(label + ": with Tools open, nothing below the list overlaps it either", below.length === 4 && below.every((x) => x.r.t >= g2.convos.b - 0.5) && g2.convos.h >= 160,
        { convos: [g2.convos.t, g2.convos.b, g2.convos.h], below: below.map((x) => [x.id, x.r.t]) });
    }

    console.log("[~122% zoom, dark]");
    if (await load(B, base, { w: 1720, h: 1050, theme: "dark", zoom: 1.22 })) layoutChecks("122% zoom", await evalJSON(B, GEOM));
    else check("122% zoom: loaded", false);

    console.log("[a wide card keeps the one-line row]");
    if (await load(B, base, { w: 1600, h: 1000, theme: "dark" })) {
      const wide = await evalJSON(B, `(async function(){
        document.getElementById("agent-rail").style.width = "900px";
        await new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); });
        var rows = [].filter.call(document.querySelectorAll("#rec-list .rec-row"), function (r) { return r.getClientRects().length; });
        var out = rows.map(function (r) { var t = r.querySelector(".rec-tgt"), n = r.querySelector(".rec-tool"); var a = t.getBoundingClientRect(), b = n.getBoundingClientRect();
          return { d: getComputedStyle(r).display, same: Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) <= 3 && a.left > b.right }; });
        document.getElementById("agent-rail").style.width = "";
        return out;
      })()`);
      check("a 900px card: rows are the one-line flex row, target beside the name", wide.length >= 4 && wide.every((r) => r.d === "flex" && r.same), wide);
      // a rail narrower than the header's one-line width (WebKit's wider
      // system font put the owner's 296px rail there): the count wraps
      const narrow = await evalJSON(B, `(async function(){
        document.getElementById("agent-rail").style.width = "250px";
        await new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); });
        var card = document.getElementById("recorder-card"), h2 = card.querySelector("h2"), t = h2.querySelector(".rec-htitle"), c = document.getElementById("rec-count");
        var cb = card.getBoundingClientRect(), tb = t.getBoundingClientRect(), kb = c.getBoundingClientRect(), ib = h2.querySelector(".ic").getBoundingClientRect();
        var out = { over: h2.scrollWidth - h2.clientWidth, countR: kb.right, cardR: cb.right, wrapped: kb.top >= tb.bottom - 1, indent: Math.round(kb.left - tb.left), titleR: tb.right, iconL: ib.left, cardL: cb.left };
        document.getElementById("agent-rail").style.width = "";
        return out;
      })()`);
      check("a 250px rail: the header never clips — the count wraps under the title, aligned with its text, inside the card",
        narrow.over <= 0 && narrow.countR <= narrow.cardR + 0.5 && narrow.titleR <= narrow.cardR + 0.5 && narrow.wrapped && Math.abs(narrow.indent) <= 1 && narrow.iconL >= narrow.cardL, narrow);
    }

    console.log("[run headers: the name gives way, the count and time never do]");
    for (const rail of ["", "262px"]) {
      if (!(await load(B, base, { w: 1600, h: 1000, theme: "dark" }))) { check("loaded", false); continue; }
      const hd = await evalJSON(B, `(async function(){
        ${rail ? 'document.getElementById("agent-rail").style.width = "' + rail + '";' : ""}
        [].forEach.call(document.querySelectorAll("#rec-list .rec-dayhd[aria-expanded=false]"), function (b) { b.click(); });
        await new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); });
        var card = document.getElementById("recorder-card").getBoundingClientRect();
        return [].filter.call(document.querySelectorAll("#rec-list .rec-runhd"), function (h) { return h.getClientRects().length; }).map(function (h) {
          var n = h.querySelector(".rec-runname").getBoundingClientRect(), c = h.querySelector(".rec-runn").getBoundingClientRect(),
              w = h.querySelector(".rec-when").getBoundingClientRect(), t = h.querySelector(".rec-tool"), hb = h.getBoundingClientRect();
          return { name: h.getAttribute("aria-label").split(",")[0], countIn: c.right <= n.right + 0.5 && c.left >= n.left, whenIn: w.right <= hb.right + 0.5 && w.left >= n.right - 0.5,
            inCard: hb.left >= card.left - 0.5 && hb.right <= card.right + 0.5, over: h.scrollWidth - h.clientWidth, title: t.getAttribute("title"), cut: t.scrollWidth > t.clientWidth + 1, h: hb.height };
        });
      })()`);
      const tag = "a " + (rail || "336px") + " panel";
      check(tag + ": the long-name runs are on screen (browser_click, browser_snapshot)", hd.some((x) => x.name === "browser_click") && hd.some((x) => x.name === "browser_snapshot"), hd.map((x) => x.name));
      check(tag + ": every run's xN count sits inside its name box, whatever the name (it used to be pushed out of the clip)", hd.every((x) => x.countIn), hd.filter((x) => !x.countIn).map((x) => x.name));
      check(tag + ": every run's time sits inside the header, after the name, and the header never overflows", hd.every((x) => x.whenIn && x.inCard && x.over <= 0), hd.filter((x) => !(x.whenIn && x.inCard && x.over <= 0)));
      check(tag + ": a name that is cut carries its full text in a title; every run header is a 40px+ target", hd.every((x) => (!x.cut || x.title === x.name) && x.h >= 39.5), hd.map((x) => [x.name, x.cut, x.title, x.h]));
    }

    console.log("[the sidebar in a short window]");
    for (const [w, h, z] of [[1500, 900, 1], [1500, 700, 1], [1500, 600, 1], [1500, 520, 1], [1500, 640, 1.22]]) {
      for (const toolsOpen of [false, true]) {
        if (!(await load(B, base, { w: w, h: h, theme: "dark", zoom: z, panel: "closed" }))) { check("loaded", false); continue; }
        const g = await evalJSON(B, `(async function(){
          var b = document.getElementById("cs-tools-hd"); if ((b.getAttribute("aria-expanded") === "true") !== ${toolsOpen}) b.click();
          await new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); });
          function R(e){ var x = e.getBoundingClientRect(); return {t:x.top, b:x.bottom, h:x.height}; }
          return { side: R(document.getElementById("agent-side")), convos: R(document.getElementById("cs-convos")), tools: R(document.getElementById("cs-tools")),
            all: (function (e) { return e.classList.contains("whole") ? e.scrollHeight : 0; })(document.getElementById("cs-tools")),
            ai: R(document.getElementById("cs-ai")), foot: R(document.getElementById("model-pill")), aihd: R(document.getElementById("cs-ai-hd")), vh: innerHeight };
        })()`);
        const tag = "a " + g.vh + "px-tall window" + (toolsOpen ? " with Tools open" : "");
        check(tag + ": the Local AI heading and its figures stay above the model row, and the model row in the window", g.aihd.b <= g.side.b + 0.5 && g.ai.b <= g.side.b + 0.5 && g.side.b <= g.foot.t + 0.5 && g.foot.b <= g.vh + 0.5, g);
        // a section opened by hand where it does not fit is shown whole, and the column scrolls
        check(tag + ": the sections give way before the list does" + (g.all ? ", and the one opened by hand is all there" : ""), g.convos.h >= Math.min(168, g.vh * 0.26) - 0.5 &&
          (!toolsOpen || (g.all ? g.tools.h >= g.all - 0.5 : g.tools.h <= g.convos.h + 0.5)), [g.convos.h, g.tools.h, g.all]);
        check(tag + ": ...and the list still shows rows (>= 100px)", g.convos.h >= 100, g.convos.h);
      }
    }

    console.log("[the sidebar's one icon column]");
    if (await load(B, base, { w: 1600, h: 1000, theme: "dark" })) {
      const cols = await evalJSON(B, `(function(){
        document.getElementById("cs-tools-hd").click();
        function row(name, ic, tx){ var i = ic.getBoundingClientRect(), t = document.createRange(); t.selectNodeContents(tx); return { name: name, c: (i.left + i.right) / 2, x: t.getBoundingClientRect().left }; }
        var out = [];
        ["tab-hub", "tab-agent", "tab-mind"].forEach(function (id) { var e = document.getElementById(id); out.push(row(id, e.querySelector(".ic"), e.querySelector(".lbl"))); });
        [].slice.call(document.querySelectorAll("#cs-convos .cs-item"), 0, 6).concat([].slice.call(document.querySelectorAll("#cs-tools .cs-item"))).forEach(function (e, i) { out.push(row("row " + i, e.querySelector(".ic"), e.querySelector(".t"))); });
        ["cs-tools-hd", "cs-ai-hd"].forEach(function (id) { var e = document.getElementById(id); out.push(row(id, e.querySelector(".chev"), e.querySelector(".t"))); });
        out.push(row("model", document.getElementById("p-model"), document.getElementById("p-model-n")));
        return out;
      })()`);
      check("every row's icon centres on x=36 and its words start at x=52: pages, conversations, tools, headings, model", cols.length >= 14 && cols.every((r) => Math.abs(r.c - 36) <= 0.75 && Math.abs(r.x - 52) <= 1.25), cols.filter((r) => Math.abs(r.c - 36) > 0.75 || Math.abs(r.x - 52) > 1.25));
      const tools = await evalJSON(B, "[].map.call(document.querySelectorAll('#cs-tools .cs-item'), function (e) { return e.textContent; })");
      check("Tools holds the quick actions only (the Hub has its own row above)", tools.length === 5 && !tools.some((t) => /widgets view/i.test(t)), tools);
    }

    console.log("[the page strip at every page width]");
    if (await load(B, base, { w: 1600, h: 900, theme: "dark", panel: "closed" })) {
      const longName = "Compare the three moving companies and draft the mail to the landlord";
      const size = (w) => B.send("Emulation.setDeviceMetricsOverride", { width: w, height: 900, deviceScaleFactor: 1, mobile: false });
      for (const side of ["open", "closed"]) {
        // open, it stands beside the page from a 1000px window on: 728px of page
        for (const p of side === "open" ? [728, 760, 1000, 1049, 1050, 1200, 1400] : [634, 640, 656, 706, 728, 868, 1049, 1050, 1200, 1400]) {
          await size(p + 32 + (side === "open" ? 240 : 0));
          await sleep(60);
          if (await evalJSON(B, "(document.documentElement.getAttribute('data-side') !== '" + side + "' && (hermesSide.toggle(), true))")) await sleep(400);   // the slide
          await sleep(60);
          const r = await evalJSON(B, `(async function(){
            var A = window.__agentTest, ht = window.hermesTurns, ms = window.hermesModelState, bad = [], notes = {}, nameW = {};
            var frames = function () { return new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); }); };
            var bar = document.getElementById("agent-bar"), note = document.getElementById("ag-note"), title = document.getElementById("ag-title");
            var states = { rest: null, tool: "using terminal", approval: "waiting for approval", away: "waiting for approval", offline: null, paused: null };
            for (var k in states) for (const name of ["Weather", ${JSON.stringify(longName)}]) {
              title.textContent = name;
              window.hermesTurns = k === "away" ? function () { return { winner: { session: "elsewhere" } }; } : ht;
              window.hermesModelState = k === "offline" || k === "paused" ? (function (v) { return function () { return v; }; })(k) : function () { return "awake"; };
              A.driveHero(states[k]);
              await frames();
              title.textContent = name;
              var b = bar.getBoundingClientRect(), els = [document.getElementById("side-toggle"), title, note, document.getElementById("ag-railbtn")]
                .map(function (e) { var x = e.getBoundingClientRect(); return { id: e.id, l: x.left, r: x.right, t: x.top, b: x.bottom, w: x.width }; }).filter(function (x) { return x.w > 0; });
              if (${side === "open"}) els.shift();             // it stands in the sidebar then
              for (var i = 1; i < els.length; i++) if (els[i].l < els[i - 1].r - 0.5) bad.push(k + ": " + els[i - 1].id + " runs into " + els[i].id);
              if (b.height !== 52 || els.some(function (e) { return e.t < b.top || e.b > b.bottom || Math.abs((e.t + e.b) / 2 - 26) > 1; })) bad.push(k + ": not one row on the line");
              if (els[els.length - 1].r > b.right + 0.5) bad.push(k + ": past the strip's edge");
              if (note.getClientRects().length) { var tr = document.createRange(); tr.selectNodeContents(note); if (tr.getBoundingClientRect().right > els[els.length - 1].l - 3.5) bad.push(k + ": the note, or its button's plate, is on the button"); }
              if (name !== "Weather") nameW[k] = Math.round(title.getBoundingClientRect().width); else if (title.scrollWidth > title.clientWidth) bad.push(k + ": a short name is cut");
              notes[k] = note.getClientRects().length ? note.textContent : "";
            }
            var way = 0; window.hermesTurns = function () { return { winner: { session: "elsewhere" } }; }; A.driveHero("waiting for approval"); await frames();
            way = !!note.querySelector("button");
            window.hermesTurns = ht; window.hermesModelState = ms; A.driveHero(null);
            var c = document.querySelector("#agent-stream .composer").getBoundingClientRect(), cc = document.querySelector("#agent-stream .chatcol").getBoundingClientRect();
            return { bad: bad, nameW: nameW, notes: notes, way: way, stage: document.querySelector(".stage").getBoundingClientRect().width, narrow: A.railNarrow(), rail: document.getElementById("agent-rail").getClientRects().length > 0,
              column: [c.width, (c.left + c.right) / 2 - (cc.left + cc.right) / 2], over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
          })()`);
          const tag = p + "px of page, sidebar " + side;
          check(tag + ": the name, the note and the button share one row and never touch, in any state, under any name", r.stage === p && r.bad.length === 0 && r.over <= 0, r);
          check(tag + ": a long name keeps 120px or more", Object.keys(r.nameW).every((k) => r.nameW[k] >= 120), r.nameW);
          check(tag + ": the note has only what cannot wait: an approval elsewhere (and the way there), and " + (side === "open" ? "nothing the sidebar already says" : "a model that will not answer"),
            r.notes.rest + r.notes.tool + r.notes.approval === "" && r.way && r.notes.away === "Waiting for approval in another conversation" && r.notes.offline === (side === "open" ? "" : "Offline") && r.notes.paused === (side === "open" ? "" : "Paused"), r.notes);
          check(tag + ": the script and the CSS agree on where the panel would go; closed, it is not there", r.narrow === (p < 1050) && !r.rail, r);
          check(tag + ": the column is 720px in the middle of the page, or the page but 8px at each side", Math.abs(r.column[0] - Math.min(720, p - 16)) <= 1 && Math.abs(r.column[1]) <= 1, r.column);
        }
      }
    }

    console.log("[the panel: closed until asked for, remembered, over a narrow page]");
    {
      const st = () => evalJSON(B, `(function(){ var r = document.getElementById("agent-rail"), a = document.activeElement; return { side: document.documentElement.getAttribute("data-side"),
        open: r.classList.contains("open"), over: getComputedStyle(r).position === "absolute", shown: r.getClientRects().length > 0, tab: (r.querySelector(".railtabs b.on") || {}).id, kept: localStorage.getItem("hermes_panel"),
        pane: [].filter.call(r.querySelectorAll(".railpane"), function (p) { return !p.hidden; }).map(function (p) { return p.id; }).join(), focus: a && a.id, exp: document.getElementById("ag-railbtn").getAttribute("aria-expanded"),
        chat: document.querySelector("#agent-stream .chatcol").getBoundingClientRect().width }; })()`);
      const press = async (id) => {
        const b = await evalJSON(B, "(function(){ var b = document.getElementById('" + id + "').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()");
        for (const type of ["mousePressed", "mouseReleased"]) await B.send("Input.dispatchMouseEvent", { type: type, x: b[0], y: b[1], button: "left", clickCount: 1 });
        await sleep(450);
      };
      const hot = async () => { for (const type of ["rawKeyDown", "keyUp"]) await B.send("Input.dispatchKeyEvent", { type: type, key: "s", code: "KeyS", windowsVirtualKeyCode: 83, modifiers: 6 }); await sleep(450); };
      const esc = async () => { for (const type of ["rawKeyDown", "keyUp"]) await B.send("Input.dispatchKeyEvent", { type: type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await sleep(250); };
      if (await load(B, base, { w: 1600, h: 900, theme: "dark", panel: "closed" })) {
        const a = await st();
        check("a first visit: closed, nothing stored, the whole page is the conversation's", !a.shown && a.exp === "false" && a.kept === null && a.chat === 1600 - 240 - 32, a);
        await press("ag-railbtn");
        const b = await st();
        check("its button opens it beside the conversation, which makes room (352px), and that is remembered", b.shown && !b.over && b.exp === "true" && JSON.parse(b.kept).open === true && b.chat === a.chat - 352, b);
        check("...on Record, filled", b.tab === "ag-railtab-record" && await evalJSON(B, "document.querySelectorAll('#rec-list .rec-row').length > 3"));
        const same = await evalJSON(B, "(function(){ var b = document.getElementById('ag-railbtn').getBoundingClientRect(); return document.elementFromPoint(b.left + 14, b.top + 14).closest('button').id; })()");
        check("...and the button stands where it stood", same === "ag-railbtn", same);
        await press("ag-railtab-pulse"); await press("ag-railbtn");
        const c = await st();
        check("the same button closes it, remembered too", !c.shown && c.exp === "false" && JSON.parse(c.kept).open === false && c.chat === a.chat, c);
        await press("ag-railbtn");
        const d = await st();
        check("...and opens it on the tab it was left on", d.shown && d.tab === "ag-railtab-pulse" && d.pane === "rail-pulse", d);
      } else check("loaded", false);
      if (await load(B, base, { w: 1290, h: 900, theme: "dark", panel: "closed" })) {         // sidebar open: 1018px of page; closed: 1258px
        const a0 = await st();
        check("(setup) 1290px, sidebar open: under 1050px of page", a0.side === "open" && !a0.shown && !a0.open, a0);
        await press("ag-railbtn"); await press("ag-railtab-screen");
        await evalJSON(B, "(document.getElementById('ag-railtab-screen').focus(), true)");
        const a1 = await st();
        check("there it opens over the page, which keeps its width, and is not stored", a1.open && a1.over && a1.tab === "ag-railtab-screen" && a1.focus === "ag-railtab-screen" && a1.exp === "true" && a1.kept === null && a1.chat === a0.chat, a1);
        await hot();
        const a2 = await st();
        check("Control-Command-S closes the sidebar: it stands beside the chat, still on Screen, focus where it was", a2.side === "closed" && a2.shown && !a2.over && !a2.open && a2.tab === "ag-railtab-screen" && a2.pane === "rail-screen" && a2.focus === "ag-railtab-screen", a2);
        await hot();
        const a3 = await st();
        check("...opens it: over the page again, same tab, same focus", a3.side === "open" && a3.open && a3.over && a3.shown && a3.tab === "ag-railtab-screen" && a3.focus === "ag-railtab-screen" && a3.exp === "true", a3);
        await press("side-toggle"); await evalJSON(B, "(document.getElementById('side-toggle').focus(), true)"); await press("side-toggle");
        const kept = await st();
        check("the sidebar's own button is no press outside: it is back, and does not take the focus from the button", kept.side === "open" && kept.open && kept.focus === "side-toggle", kept);
        await press("ag-railbtn");
        const a6 = await st();
        check("its button closes it over the page as well, and that is remembered: closed is closed", !a6.open && !a6.shown && a6.focus === "ag-railbtn" && a6.exp === "false" && JSON.parse(a6.kept).open === false, a6);
        await press("ag-railbtn"); await esc();
        const a9 = await st();
        check("Esc closes it over the page and gives the focus back to its button", !a9.open && a9.focus === "ag-railbtn" && a9.exp === "false", a9);
        await press("ag-railbtn"); await press("input");
        const a10 = await st();
        check("a press on the page behind it closes it, and lands", !a10.open && a10.focus === "input", a10);
        await press("side-toggle"); await press("ag-railbtn"); await press("input"); await press("side-toggle");
        const a7 = await st();
        check("one beside the chat that nobody was using folds away when the room goes", a7.side === "open" && !a7.open && !a7.shown && a7.exp === "false", a7);
        await press("side-toggle");
        const a11 = await st();
        check("...and is back when the room is", a11.shown && !a11.over && a11.exp === "true", a11);
        await evalJSON(B, "(document.getElementById('ag-railtab-screen').focus(), true)"); await hot();
        const a8 = await st();
        check("...one with the focus in it stays, over the page", a8.side === "open" && a8.open && a8.over && a8.focus === "ag-railtab-screen", a8);
      } else check("loaded", false);
    }

    console.log("[real keys on a group header, through the rail's own poll]");
    if (await load(B, base, { w: 1600, h: 1000, theme: "dark" })) {
      await evalJSON(B, "(function(){ document.querySelector('#rec-list .rec-runhd').focus(); return true; })()");
      const st = () => evalJSON(B, "(function(){ var b = document.querySelector('#rec-list .rec-runhd'); return { exp: b.getAttribute('aria-expanded'), focus: document.activeElement === b, body: !document.getElementById(b.getAttribute('aria-controls')).hidden, n: b.querySelector('.rec-runn').textContent }; })()");
      const s0 = await st();
      check("(setup) the terminal run is folded and focused", s0.exp === "false" && s0.focus && !s0.body && s0.n === "×7", s0);
      await key(B, "Enter"); await sleep(150);
      const s1 = await st();
      check("Enter opens it (once — no double toggle), focus stays on the header", s1.exp === "true" && s1.body && s1.focus, s1);
      await sleep(3400);                                     // the rail's 3 s poll runs
      const s2 = await st();
      check("...the rail's poll keeps it open and focus on it", s2.exp === "true" && s2.body && s2.focus, s2);
      await key(B, " "); await sleep(150);
      const s3 = await st();
      check("Space closes it, focus stays", s3.exp === "false" && !s3.body && s3.focus, s3);
      const day = await evalJSON(B, "(function(){ var b = [].find.call(document.querySelectorAll('#rec-list .rec-dayhd'), function (x) { return x.getAttribute('aria-expanded') === 'false'; }); b.focus(); return b.getAttribute('aria-controls'); })()");
      await key(B, "Enter"); await sleep(60);
      const moving = await evalJSON(B, "(function(){ var box = document.getElementById(" + JSON.stringify(day) + "); return { open: !box.hidden, anims: box.getAnimations({ subtree: true }).length, focus: document.activeElement && document.activeElement.getAttribute('aria-controls') }; })()");
      check("Enter on a collapsed day opens it, and its revealed rows fade in through the real Motion runtime", moving.open && moving.anims > 0 && moving.focus === day, moving);
    }

    console.log("[OS reduced motion]");
    if (await load(B, base, { w: 1600, h: 1000, theme: "dark", reduce: true })) {
      const r = await evalJSON(B, `(async function(){
        var b = [].find.call(document.querySelectorAll("#rec-list .rec-dayhd"), function (x) { return x.getAttribute("aria-expanded") === "false"; });
        b.click();
        var box = document.getElementById(b.getAttribute("aria-controls"));
        var run = box.querySelector(".rec-runhd"); if (run) run.click();
        await new Promise(function (r) { requestAnimationFrame(r); });
        return { open: !box.hidden, anims: box.getAnimations({ subtree: true }).length,
          dirty: [].filter.call(box.querySelectorAll("*"), function (e) { return e.style && /opacity|transform/.test(e.style.cssText); }).length };
      })()`);
      check("expanding a day and a run starts no animation and leaves no inline style", r.open && r.anims === 0 && r.dirty === 0, r);
    }
    check("hermetic: no request left for any origin but this file's loopback server", blocked.length === 0, blocked.slice(0, 5));
  } finally { B.close(); srv.close(); }
  console.log("TESTS " + pass + " passed " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("FAIL crashed: " + (e && e.stack || e)); console.log("TESTS " + pass + " passed " + (fail + 1) + " failed"); process.exit(1); });
