// t_agent_live_real.js — whole turns on the Agent page, with the real figure
// (aux_figure.js on a real canvas) and the real animation libraries. Each turn
// is led step by step from this file: it says what the server answers next and
// waits for the page to show it.
//   * every kind of work has its own picture, on one line, one figure at a time
//   * the steps fold into one line that opens; a reload draws the same line, and
//     a reload in the middle of a turn goes on with it, on the server's seconds
//   * an approval while a command runs: the figure waits and nothing moves until
//     the owner has clicked; Approve and Deny
//   * Stop; a turn of 40 steps
//   * no frame and no picture is asked for while nothing happens (the empty page
//     40 seconds after the last hand), while an approval waits (once the figure
//     has breathed for its 20 seconds), under Reduce Motion, or on a hidden page
//   * text from the outside in EVERY field of the poll stays text
// The words, the hold times and the logic are unit/t_live_turn.js; the layout,
// contrast and scroll are t_live_turn_real.js; the drawing is unit/t_figure.js.
//
//   * Hermetic: the REAL dashboard/index.html and its aux files, and the /api
//     answers, come from a 127.0.0.1 server this file starts; a request for any
//     other origin is failed by the DevTools Fetch domain. No dashboard, no model.
//   * Needs, and SKIPs without: a Chromium (HERMES_CHROME, or the one
//     Playwright installs) and node 22+ (a global WebSocket).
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
  else { fail++; console.log("  FAIL " + name + (extra === undefined ? "" : "  <- " + (typeof extra === "string" ? extra : JSON.stringify(extra)).slice(0, 900))); }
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

// ---- the dashboard this file plays -------------------------------------------
const SESS = "chat-live";
const FIX = { "/api/onboarding/state": { ok: true, done: true, onboarded: true }, "/api/actions": { actions: [] } };
const S = { t0: 0, n: 0, poll: {}, history: [], inflight: null, posts: [] };
const clock = () => Math.round((Date.now() - S.t0) / 100) / 10;
function api(p, body) {
  if (p === "/api/chat") { S.posts.push([p, body]); S.t0 = Date.now(); S.n++; return { job: "J" + S.n }; }
  if (/^\/api\/chat\/(approve|stop)$/.test(p)) { S.posts.push([p, body]); return { ok: true }; }
  if (p === "/api/chat/poll") return Object.assign({ ok: true, state: "running", text: "", status: "", approval: null, done: false, reply: "", deep: null, submitted: true, steps: [], steps_dropped: 0, coming: null, elapsed: clock() }, S.poll);
  if (p === "/api/history") return { messages: S.history, title: "", inflight_job: S.inflight };
  if (p === "/api/sessions") return { sessions: [{ id: SESS, title: "Finches", ts: 1 }], total: 1 };
  return FIX[p] || { ok: true };
}
// what a test sees of the page: every figure and the states it was given, the
// frames asked for by any script, the pictures drawn, the addresses opened
const SHIM = `<script>
(function(){
  var q = new URLSearchParams(location.search);
  try { localStorage.setItem("hermes_view","agent"); localStorage.setItem("hermes_session","${SESS}"); localStorage.setItem("hermes_theme", q.get("theme") || "dark"); } catch (e) {}
  window.__n = { raf: 0, fig: 0, pic: 0 }; window.__figs = []; window.__opened = [];
  var raf = window.requestAnimationFrame; window.requestAnimationFrame = function (f) { __n.raf++; if (/aux_figure\.js/.test(new Error().stack)) __n.fig++; return raf.call(window, f); };
  var P = CanvasRenderingContext2D.prototype, clear = P.clearRect;
  P.clearRect = function () { if (this.canvas.closest(".fig")) __n.pic++; return clear.apply(this, arguments); };
  window.open = function (u) { __opened.push(String(u)); return null; };
  var real; Object.defineProperty(window, "HermesFigure", { configurable: true, get: function () { return real; }, set: function (H) {
    var make = H.create;
    H.create = function (el, o) { var f = make(el, o), r = { size: o.size, said: [o.state], hits: 0, gone: false }, set = f.set, hit = f.hit, end = f.destroy;
      f.set = function (s) { r.said.push(s); return set(s); }; f.hit = function (n) { r.hits += n; return hit(n); }; f.destroy = function () { r.gone = true; return end(); };
      __figs.push(r); return f; };
    real = H; } });
  var hid = false; window.__hide = function (v) { hid = v; document.dispatchEvent(new Event("visibilitychange")); };
  Object.defineProperty(document, "hidden", { configurable: true, get: function () { return hid; } });
  Object.defineProperty(document, "visibilityState", { configurable: true, get: function () { return hid ? "hidden" : "visible"; } });
})();
</script>`;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "application/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json" };
function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = req.url.split("?")[0], sent = "";
      if (p === "/") p = "/index.html";
      if (p.indexOf("/api/") === 0) {
        req.on("data", (c) => { sent += c; });
        req.on("end", () => { let b = null; try { b = JSON.parse(sent); } catch (e) {} res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(api(p, b))); });
        return;
      }
      const f = path.join(DASH, p.replace(/^\/+/, ""));
      if (f.indexOf(DASH + path.sep) !== 0 || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
      let body = fs.readFileSync(f);
      if (p === "/index.html") body = Buffer.from(String(body).replace("<head>", "<head>" + SHIM));
      res.writeHead(200, { "Content-Type": TYPES[path.extname(p)] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(body);
    });
    srv.listen(0, "127.0.0.1", () => resolve(srv));
  });
}

// ---- DevTools protocol, minimal ---------------------------------------------
async function openBrowser(chrome) {
  const port = 9300 + Math.floor(Math.random() * 600);
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), "hermes-agentlive-chrome-"));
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
let B = null, base = "";
async function ev(expr) {
  const r = await B.send("Runtime.evaluate", { expression: "(async function(){ return JSON.stringify(await (" + expr + ")); })()", awaitPromise: true, returnByValue: true });
  const v = r.result && !r.result.exceptionDetails && r.result.result && r.result.result.value;
  if (!v) throw new Error("evaluate failed: " + JSON.stringify(r.result && (r.result.exceptionDetails || r.result)).slice(0, 400) + " in " + expr.slice(0, 120));
  return JSON.parse(v);
}
async function until(expr, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < (ms || 8000)) { try { if (await ev(expr)) return true; } catch (e) { if (!/evaluate failed/.test(e)) throw e; } await sleep(50); }
  return false;
}
async function load(o) {
  o = o || {};
  await B.send("Emulation.setDeviceMetricsOverride", { width: o.w || 1300, height: 800, deviceScaleFactor: 1, mobile: false });
  await B.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: o.theme || "dark" }, { name: "prefers-reduced-motion", value: o.reduce ? "reduce" : "no-preference" }] });
  await B.send("Page.navigate", { url: "about:blank" });
  await B.send("Page.navigate", { url: base + "/?theme=" + (o.theme || "dark") });
  const ok = await until("location.port && document.readyState === 'complete' && !!document.querySelector('#agent-stream .chatcol #msgs') && typeof sendMsg === 'function' && !histLoading && !!document.querySelector('#msgs').children.length", 20000);
  await sleep(500);
  if (!ok) throw new Error("the page did not load");
  // the libraries come once, 2.5 s after the page, and GSAP's clock runs out after that
  if (!o.reduce) await until("window.gsap && window.anime", 6000);
  await until("(window.__q = (window.__q || []).concat(__n.raf).slice(-8)).length === 8 && __q[0] === __q[7]", 8000);
}
// the page starts with a new conversation: this one is opened from the sidebar
async function reload(o) {
  await load(o);
  await click('#agent-side .cs-item[data-sid="' + SESS + '"] .t');
  await until("session === '" + SESS + "' && !histLoading && document.querySelectorAll('#msgs .bubble').length > 0"); await sleep(300);
}
// a fresh conversation, and the message that starts a turn in it
async function begin(poll, o) {
  S.history = []; S.inflight = null; S.posts = []; S.poll = poll || {};
  await load(o);
  await ev("(function(){ document.getElementById('input').value = 'How do zebra finches learn to sing?'; sendMsg(); return true; })()");
}
const LOOK = `(function(){
  var m = document.getElementById("msgs"), t = function (e) { return e ? e.textContent : null; }, l = m.querySelector(".turn-now"), f = __figs.filter(function (x) { return !x.gone; }), sum = m.querySelector(".turn-sum");
  return { say: l && t(l.querySelector(".tn-l")), sec: l && t(l.querySelector(".tn-s")), on: l && t(l.querySelector(".tn-on")), lines: m.querySelectorAll(".turn-now").length,
    figs: m.querySelectorAll("canvas").length, live: f.length, state: f.length ? f[0].said[f[0].said.length - 1] : null, size: f.length ? f[0].size : 0, hits: f.length ? f[0].hits : 0,
    rows: [].filter.call(m.querySelectorAll(".ts"), function (r) { return r.offsetHeight > 0; }).map(function (r) { return t(r.querySelector(".ts-a")) + " | " + t(r.querySelector(".ts-r")); }),
    sum: sum && sum.offsetHeight ? t(sum) : null, open: sum && sum.getAttribute("aria-expanded"), card: !!m.querySelector(".approval"),
    said: [].map.call(m.querySelectorAll(".bubble"), function (b) { return (b.classList.contains("err") ? "ERR " : "") + t(b.querySelector(".md") || b).trim(); }) };
})()`;
const look = () => ev(LOOK);
const says = async (say, ms) => { const ok = await until("(document.querySelector('#msgs .turn-now .tn-l') || {}).textContent === " + JSON.stringify(say), ms || 8000); return ok ? look() : Object.assign(await look(), { waited: say }); };
async function finish(o) {                    // the reply is there
  S.poll = Object.assign({ steps: S.poll.steps || [], done: true, ok: true, state: "done", text: "They listen first.", reply: "They listen first.", persisted: true, elapsed: clock() }, o);
  S.history = [{ role: "user", text: "How do zebra finches learn to sing?", ts: 1 }, { role: "bot", text: S.poll.reply, ts: 2, steps: S.poll.steps, steps_dropped: S.poll.steps_dropped, err: !!o && o.stopped === true, stopped: !!o && o.stopped === true }];
  S.inflight = null;
  await until("!document.querySelector('#msgs .turn-now') && !chatInflight.size"); await sleep(600);
}
// what the page asks for in ms of a moment in which nothing changes. The page's
// own pollers may measure once (scrollCue); an animation is 60 a second
async function quiet(ms) { const a = await ev("__n"); await sleep(ms); const b = await ev("__n"); return { raf: b.raf - a.raf, fig: b.fig - a.fig, pic: b.pic - a.pic }; }
// the page's own clock (animations read it) goes on by s seconds at once
const later = (s) => ev("(function () { var now = performance.now.bind(performance); performance.now = function () { return now() + " + s * 1000 + "; }; return true; })()");
const still = (q) => q.pic === 0 && q.raf <= 2;
// the picture on the canvas: how much ink, in 13 x 13 fields, and its colour
const INK = `(function(){
  var c = document.querySelector("#msgs canvas"), n = c.width, d = c.getContext("2d").getImageData(0, 0, n, n).data, g = Array(169).fill(0), rgb = [0, 0, 0], k = 0;
  for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) { var i = (y * n + x) * 4, a = d[i + 3]; if (!a) continue;
    g[Math.floor(y / n * 13) * 13 + Math.floor(x / n * 13)] += a / 255; if (a > 250) { k++; for (var j = 0; j < 3; j++) rgb[j] += d[i + j]; } }
  return { grid: g.map(function (v) { return Math.round(v * 10) / 10; }), rgb: rgb.map(function (v) { return Math.round(v / k); }), ink: Math.round(g.reduce(function (a, b) { return a + b; }, 0)) };
})()`;
const apart = (a, b) => a.grid.reduce((s, v, i) => s + Math.abs(v - b.grid[i]), 0) / (a.ink + b.ink);
async function click(sel) {
  const r = await ev("(function(){ var r = document.querySelector(" + JSON.stringify(sel) + ").getBoundingClientRect(); return [r.left + Math.min(r.width / 2, 24), r.top + r.height / 2]; })()");   // (a row's own buttons lie over its middle)
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await B.send("Input.dispatchMouseEvent", { type, x: r[0], y: r[1], button: type === "mouseMoved" ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1 });
}

// ---- the steps ----------------------------------------------------------------
const SRC = [{ host: "www.birdlife.org.au", title: "Song", url: "https://www.birdlife.org.au/song" }, { host: "en.wikipedia.org", title: "Zebra finch", url: "https://en.wikipedia.org/wiki/Zebra_finch" }];
const step = (id, tool, kind, detail, o) => Object.assign({ id, tool, kind, label: "", detail, at: 0, ms: 1200, state: "ended" }, o);
const running = (s, at) => { const r = Object.assign({}, s, { at: at === undefined ? clock() : at, ms: null, state: "running" }); delete r.count; delete r.sources; delete r.exit; return r; };
// [the step once it is over, the figure, the line while it runs, its row after]
const WORK = [
  [step("s1", "web_search", "searching", "zebra finch song", { count: 8, sources: SRC }), "searching", "Searching the web", "Searched the web for zebra finch song | 8 results1.2s"],
  [step("s2", "web_extract", "reading", "https://en.wikipedia.org/wiki/Zebra_finch", { count: 1 }), "reading", "Reading a page", "Read en.wikipedia.org/wiki/Zebra_finch | 1.2s"],
  [step("s3", "terminal", "running", "wc -w draft.md", { exit: 0 }), "running", "Running a command", "Ran wc -w draft.md | exit 01.2s"],
  [step("s4", "read_file", "files", "~/notes/birds.md"), "files", "Reading a file", "Read ~/notes/birds.md | 1.2s"],
  [step("s5", "patch", "editing", "~/notes/draft.md"), "editing", "Editing a file", "Edited ~/notes/draft.md | 1.2s"],
  [step("s6", "computer_use", "screen", "click"), "screen", "Using the screen", "Clicked on the screen | 1.2s"],
  [step("s7", "memory", "memory", "user"), "memory", "Updating memory", "Updated memory | 1.2s"],
  [step("s8", "skill_view", "skill", "long-report"), "skill", "Reading the skill", "Read the skill long-report | 1.2s"],
  [step("s9", "delegate_task", "delegating", "Check the dates"), "delegating", "Giving a task to a helper", "Gave a task to a helper: Check the dates | 1.2s"],
  [step("s10", "terminal", "claude", "curl ..."), "claude", "Asking Claude", "Asked Claude | 1.2s"],
  [step("s11", "mcp__linear__list_issues", "other", "open", { label: "Using linear list issues" }), "running", "Using linear list issues", "Used linear list issues: open | 1.2s"]
];
const bare = (t) => t.replace(/<0\.1s|\d+(\.\d)?s$/, "");           // a row without its time

async function scenario(name, fn) {
  console.log("[" + name + "]");
  try { await fn(); } catch (e) { check(name + " (ran to its end)", false, String(e && e.stack || e).split("\n").slice(0, 3).join(" | ")); }
}

(async function main() {
  console.log("Whole turns on the Agent page, in headless Chromium (the real figure and libraries)");
  if (typeof WebSocket === "undefined") skipAll("this node has no global WebSocket (needs 22+)");
  const chrome = findChrome();
  if (!chrome) skipAll("no Chromium found (set HERMES_CHROME, or `playwright install chromium`)");
  const srv = await serve(), blocked = [], errors = [];
  base = "http://127.0.0.1:" + srv.address().port;
  B = await openBrowser(chrome);
  try {
    await B.send("Page.enable"); await B.send("Runtime.enable");
    await B.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
    B.onEvent((e) => {
      if (e.method === "Runtime.exceptionThrown") errors.push(e.params.exceptionDetails.text + " " + ((e.params.exceptionDetails.exception || {}).description || ""));
      if (e.method === "Page.javascriptDialogOpening") { errors.push("a dialog: " + e.params.message); B.send("Page.handleJavaScriptDialog", { accept: true }); }
      if (e.method !== "Fetch.requestPaused") return;
      const u = e.params.request.url;
      if (u.indexOf(base + "/") === 0 || /^(data|blob|about):/.test(u)) B.send("Fetch.continueRequest", { requestId: e.params.requestId });
      else { blocked.push(u); B.send("Fetch.failRequest", { requestId: e.params.requestId, errorReason: "BlockedByClient" }); }
    });

    await scenario("a turn with every kind of work", async function () {
      S.history = []; S.poll = {}; await load();
      let v = await look();
      check("an empty conversation has the one figure, at home, 152px", v.figs === 1 && v.live === 1 && v.state === "home" && v.size === 152, v);
      let q0 = await quiet(1500);
      check("...it lives, and it is all that asks for frames", q0.pic > 25 && q0.pic <= 100 && q0.raf - q0.fig <= 2, q0);
      await later(45); await sleep(4000); q0 = await quiet(1500);
      check("...45 seconds without a hand: it is at rest, and nothing asks for a frame", still(q0), q0);
      for (let i = 0; i < 4; i++) { await ev("(document.querySelector('#msgs').dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', clientX: innerWidth / 2 + " + i + ", clientY: innerHeight / 2 })), true)"); await sleep(30); }
      q0 = await quiet(600);
      check("...the pointer comes back: it is awake", q0.pic > 10 && q0.raf - q0.fig <= 2, q0);
      await begin({ submitted: false, status: "Waking the model from sleep — about 30s…" });
      v = await says("Waking the model from sleep");
      check("the model is starting: that figure, and what the server expects", v.state === "starting" && v.on === "About 30s" && v.figs === 1 && v.size === 44, v);
      const q1 = await quiet(1000);
      check("...it moves, at 60 pictures a second at most (owner, 2026-12-23)", q1.pic >= 10 && q1.pic <= 64, q1);
      S.poll = { status: "Waking the model from sleep — about 30s…" };                 // the server leaves it standing
      v = await says("Thinking");
      check("thinking", v.state === "thinking" && v.on === "", v);
      const done = [], bad = [];
      for (const [s, fig, say] of WORK) {
        S.poll = { steps: done.concat(running(s)) };
        v = await says(say); await sleep(550);
        const ink = await ev(INK);
        if (!(v.say === say && v.state === fig && v.figs === 1 && v.lines === 1 && v.size === 44 && ink.ink > 100)) bad.push([say, v, ink.ink]);
        s.at = clock() - 1.2; done.push(s);
      }
      check("each of the " + WORK.length + " kinds: its line, its state of the one figure, a picture on the canvas", !bad.length, bad);
      S.poll = { steps: done, coming: { tool: "write_file", kind: "editing", label: "Writing" } };
      v = await says("Preparing to write a file");
      check("a call that takes long to write is only being prepared: the figure still thinks", v.state === "thinking", v);
      check("the rows say what was done, the last four in sight", v.rows.join(" / ") === WORK.slice(-4).map((w) => w[3]).join(" / ") && v.sum === "7 earlier steps", [v.rows, v.sum]);
      S.poll = { steps: done, text: "They listen" };
      v = await says("Writing");
      for (let i = 0; i < 10 && !/They listen/.test(v.said[1] || ""); i++) { await sleep(50); v = await look(); }   // (its last word waits up to half a second for its end: aux_flow.js)
      check("the reply arrives: the figure writes, under the words, in the same bubble", v.state === "writing" && v.said.length === 2 && /They listen/.test(v.said[1]), v);
      const all = await ev("__figs.map(function (f) { return [f.size, f.gone, f.hits]; })");
      check("one figure from the send to here, and only the 8 results that came lit a point", all.length === 2 && all[0][1] && !all[1][1] && all[1][2] === 8, all);
      await finish({ steps: done }); v = await look();
      const line = v.sum;
      check("the reply is there: one line over it, no figure", /^Searched the web, read 1 page, ran 1 command, edited 1 file, 7 other steps, \d+s$/.test(line) && !v.lines && !v.figs && !v.live && !v.rows.length && v.said.length === 2, v);
      const q2 = await quiet(1500);
      check("...and the page is still: no frame, no picture", still(q2), q2);
      await click("#msgs .turn-sum"); await sleep(400); v = await look();
      const rows = v.rows;
      check("a click opens it: every step, in order", v.open === "true" && rows.join(" / ") === WORK.map((w) => w[3]).join(" / "), rows);
      await click("#msgs .ts-src a");
      check("...a source opens outside the app", (await ev("__opened")).join() === SRC[0].url, await ev("__opened"));
      await click("#msgs .turn-sum"); await sleep(300);
      check("...and a second click closes it", (await look()).rows.length === 0);

      await reload(); v = await look();
      check("after a reload: the same line, the reply once, no figure", v.sum === line && v.open === "false" && v.said.join(" / ") === "How do zebra finches learn to sing? / They listen first." && !v.figs && !v.live, v);
      const q3 = await quiet(1000);
      check("...drawn without a frame", still(q3) && (await ev("__figs.filter(function (f) { return !f.gone; }).length")) === 0, q3);
      await click("#msgs .turn-sum"); await sleep(400); v = await look();
      check("...with the same steps in it", v.rows.join(" / ") === rows.join(" / "), v.rows);
    });

    await scenario("a reload in the middle of a turn", async function () {
      const a = step("s1", "web_search", "searching", "zebra finch song", { at: 1, count: 8, sources: SRC }), b = step("s2", "terminal", "running", "npm run build", { at: 3 });
      await begin({ steps: [a, running(b, 3)] });
      await says("Running a command"); S.t0 = Date.now() - 23000;
      S.history = [{ role: "user", text: "How do zebra finches learn to sing?", ts: 1 }]; S.inflight = "J" + S.n;
      await reload(); let v = await says("Running a command");
      check("the turn goes on: the step, its figure, the one before it as a row", v.state === "running" && v.figs === 1 && v.on === "npm run build" && v.rows.length === 1 && /^Searched the web for zebra finch song/.test(v.rows[0]), v);
      check("...its seconds are the server's, not the page's", parseInt(v.sec, 10) >= 20, v.sec);
      check("...Stop is there for it", await ev("!document.getElementById('stopbtn').hidden && document.getElementById('send').hidden"));
      await finish({ steps: [a, Object.assign({}, b, { exit: 0, ms: 20000 })] }); v = await look();
      check("...and ends as any other: the line, the reply once", v.sum === "Searched the web, ran 1 command, 22s" && v.said.length === 2 && !v.figs, v);
    });

    await scenario("an approval while a command runs", async function () {
      const AP = { approval_id: "a1", command: "rm -rf build", description: "recursive delete" };
      const old = step("s1", "read_file", "files", "notes.md"), cmd = step("s2", "terminal", "running", "rm -rf build", { at: 2 });
      for (const yes of [true, false]) {
        const label = yes ? "Approve" : "Deny";
        await begin({ steps: [old, running(cmd, 2)] }); await says("Running a command"); await sleep(500);
        S.poll = { state: "approval", approval: AP, steps: [old, running(cmd, 2)] };
        let v = await says("Waiting for your approval");
        check(label + ": the line and the card say it; the command is not said to run", v.card && v.state === "waiting" && v.sec === "" && v.on === "" && v.rows.length === 1, v);
        await sleep(700);
        const ink = await ev(INK), warn = await ev("(getComputedStyle(document.documentElement).getPropertyValue('--warn').trim().match(/[0-9a-f]{2}/gi) || []).map(function (h) { return parseInt(h, 16); })");
        check(label + ": the figure is in the colour of a question", ink.rgb.every((c, i) => Math.abs(c - warn[i]) <= 6), [ink.rgb, warn]);
        let q = await quiet(1600); const a = await ev("document.getElementById('msgs').getAnimations({ subtree: true }).filter(function (a) { return a.playState === 'running'; }).length");
        check(label + ": while it waits nothing moves but the figure, which breathes a few times", q.raf - q.fig <= 2 && a === 0, [q, a]);
        await later(25); await sleep(300); q = await quiet(1600);
        check(label + ": ...then that stands too, poll after poll: no frame, no picture", still(q), q);
        check(label + ": the card is as it was: Approve, then Deny", (await ev("[].map.call(document.querySelectorAll('#msgs .approval button'), function (b) { return b.textContent; })")).join() === "Approve,Deny");
        await click("#msgs .approval button:nth-child(" + (yes ? 1 : 2) + ")");
        v = await says(yes ? "Running a command" : "You denied it", 600);                          // the poll still says "approval"
        check(label + ": the line follows the click, not the next poll", !v.waited && !v.card && v.state === (yes ? "running" : "stopped") && v.on === (yes ? "rm -rf build" : "") && v.sec === "", v);   // which step was denied is known when it comes back
        const sent = S.posts.filter((p) => p[0] === "/api/chat/approve").map((p) => p[1]);
        check(label + ": one answer went out, for this request", sent.length === 1 && sent[0].choice === (yes ? "approve" : "deny") && sent[0].approval_id === "a1" && sent[0].job === "J" + S.n, sent);
        await sleep(800); check(label + ": the card does not come back", !(await look()).card);
        await finish({ steps: [old, Object.assign({}, cmd, yes ? { ms: 6000, exit: 0 } : { ms: 5000, state: "blocked" })] }); v = await look();
        check(label + ": the line of the turn", v.sum === (yes ? "Read 1 file, ran 1 command, 8s" : "Read 1 file, 1 step not allowed, 7s") && !v.figs, v.sum);
      }
    });

    await scenario("Stop", async function () {
      const a = step("s1", "web_search", "searching", "zebra finch song", { at: 1, count: 0 }), b = step("s2", "terminal", "running", "sleep 100", { at: 3 });
      await begin({ steps: [a, running(b, 3)], can_stop: true }); await says("Running a command"); await sleep(500);
      await click("#stopbtn"); await sleep(200);
      check("the button asks once, for this turn, and says it is stopping", S.posts.filter((p) => p[0] === "/api/chat/stop").map((p) => p[1].job).join() === "J" + S.n && await ev("document.getElementById('stopbtn').getAttribute('aria-label')") === "Stopping…", S.posts);
      S.poll = Object.assign({}, S.poll, { stopping: true, status: "stopping…" });
      let v = await says("Stopping"); await sleep(2000);          // until its last dot stands
      const q = await quiet(1000);
      check("stopping: the still square, no seconds, no frames", v.state === "stopped" && v.sec === "" && still(q), [v, q]);
      await finish({ stopped: true, ok: false, err: true, reply: "Stopped by you.", text: "", steps: [a, Object.assign({}, b, { ms: null, unknown: true })] }); v = await look();
      check("the open step is not called done, and the turn is no error", v.sum === "Searched the web, ran 1 command, 1 step with no known result" && v.said[1] === "Stopped by you." && !v.figs, v);
      await reload(); const r = await look();
      check("...nor after a reload", r.sum === v.sum && r.said.join() === v.said.join(), r);
      await click("#msgs .turn-sum"); await sleep(300); v = await look();
      check("...and its row says what is known", v.rows.map(bare).join(" / ") === "Searched the web for zebra finch song | no results / Tried to run sleep 100 | not known how it ended", v.rows);
    });

    await scenario("Reduce Motion", async function () {
      const pics = {};
      await begin({}, { reduce: true }); await says("Thinking"); await sleep(400);
      pics.thinking = await ev(INK);
      const moves = [];
      for (const [s, fig, say] of WORK.slice(0, 10)) {
        S.poll = { steps: [running(s)] };
        const v = await says(say); await sleep(500);
        if (v.waited) moves.push([say, v]);
        pics[fig] = await ev(INK);
        const q = await quiet(500); if (!still(q)) moves.push([say, q]);
      }
      check("a still picture for each step, and no frame", !moves.length, moves);
      const names = Object.keys(pics), same = [];
      names.forEach((a, i) => names.slice(i + 1).forEach((b) => { const d = apart(pics[a], pics[b]); if (d < .25) same.push([a, b, Math.round(d * 100) / 100]); }));
      check("...and no two of the " + names.length + " are alike", names.length === 11 && !same.length, same);
      const sec = await look(); await sleep(1100);
      check("the seconds go on: they are not motion", parseInt((await look()).sec, 10) > (parseInt(sec.sec, 10) || 0), sec.sec);
      await finish({ steps: WORK.slice(0, 3).map((w) => w[0]) });
      const a = await ev("document.getElementById('msgs').getAnimations({ subtree: true }).length"), dirty = await ev("[].filter.call(document.querySelectorAll('#msgs *'), function (e) { return /opacity|transform/.test(e.style.cssText); }).length");
      check("the fold is there at once, nothing moving and no style left", a === 0 && dirty === 0 && !!(await look()).sum, [a, dirty]);
      // the app's own switch, in the middle of a step
      await begin({ steps: [running(WORK[0][0])] }); await says("Searching the web"); await sleep(600);
      const on = await quiet(600); await ev("(document.documentElement.setAttribute('data-reduce', ''), true)"); await sleep(200); const off = await quiet(600);
      await ev("(document.documentElement.removeAttribute('data-reduce'), true)"); await sleep(100); const again = await quiet(600);
      check("the switch in the app stops the figure where it is, and starts it again", on.pic > 5 && still(off) && again.pic > 5, [on, off, again]);
      S.poll = { gone: true }; await sleep(900);
    });

    await scenario("a hidden page", async function () {
      const a = WORK[0][0], b = Object.assign({}, WORK[2][0]);
      await begin({ steps: [running(a)] }); await says("Searching the web"); await sleep(700);
      const q0 = await quiet(2200);                    // three polls
      check("while a step runs the figure is all that asks for frames", q0.pic > 25 && q0.raf - q0.fig <= 6, q0);
      await ev("(__hide(true), true)"); await sleep(200);
      const q = await quiet(1200);
      check("hidden: no picture and no frame, though the step goes on", still(q), q);
      S.poll = { steps: [a, running(b)] }; await sleep(2200);
      await ev("(__hide(false), true)"); await sleep(300);
      let v = await look();
      check("back: it says what goes on now, not what it was", v.say === "Running a command" && v.state === "running" && v.rows.length === 1, v);
      check("...and the figure moves again", (await quiet(600)).pic > 5);
      await ev("(__hide(true), true)"); await finish({ steps: [a, b] }); const q2 = await quiet(600);
      await ev("(__hide(false), true)"); await sleep(300); v = await look();
      check("a turn that ended while hidden is folded, with its reply", /^Searched the web, ran 1 command/.test(v.sum) && !v.figs && !v.lines && /They listen first/.test(v.said[1]) && still(q2), [v, q2]);
      check("...at full strength: no entrance hangs half way", await ev("[].every.call(document.querySelectorAll('#msgs .turn-sum, #msgs .bubble, #msgs .md'), function (e) { return getComputedStyle(e).opacity === '1' && e.getAnimations().length === 0; })"));
    });

    await scenario("a turn of 40 steps", async function () {
      const all = Array.from({ length: 40 }, (x, i) => step("s" + i, i % 4 ? "terminal" : "web_search", i % 4 ? "running" : "searching", "number " + i, i % 4 ? { at: i, ms: 900, exit: 0 } : { at: i, ms: 900, count: 5, sources: SRC }));
      await begin({}); await says("Thinking"); S.t0 = Date.now() - 41000;
      let v; const slow = [];
      for (const n of [3, 12, 25, 39]) {
        S.poll = { steps: all.slice(0, n).concat(running(all[n], n)) };
        v = await until("(document.querySelector('#msgs .tn-on') || {}).textContent === 'number " + n + "'") ? await look() : null;
        if (!v || v.rows.length !== Math.min(4, n) || v.figs !== 1 || (n > 4 && v.sum !== (n - 4) + " earlier step" + (n === 5 ? "" : "s"))) slow.push([n, v]);
      }
      check("the last four are in sight and the rest are counted, however many there are", !slow.length, slow);
      const g = await ev("(function(){ var m = document.getElementById('msgs'); return { end: m.scrollHeight - m.scrollTop - m.clientHeight, h: m.querySelector('.turn').offsetHeight + m.querySelector('.turn-now').offsetHeight }; })()");
      check("...so the turn stays small, and in view", g.h < 260 && g.end <= 2, g);
      const keep = await ev("(window.__row = document.querySelectorAll('#msgs .ts')[38], !!window.__row)"); await sleep(1600);
      check("...and polls with nothing new write no row again", keep && await ev("window.__row.isConnected"));
      await click("#msgs .turn-sum"); await sleep(400); v = await look();
      check("the button shows them all while it runs", v.rows.length === 39 && v.open === "true" && v.lines === 1, [v.rows.length, v.open]);
      await finish({ steps: all }); v = await look();
      check("the turn is over: they stay open, under one line", v.sum === "Searched the web 10 times, ran 30 commands, 39s" && v.rows.length === 40, [v.sum, v.rows.length]);
      await reload(); v = await look();
      check("...and are folded again after a reload", v.sum === "Searched the web 10 times, ran 30 commands, 39s" && !v.rows.length, [v.sum, v.rows.length]);
    });

    await scenario("text from the outside, in every field", async function () {
      const X = (n) => "x" + n + '"\'><img src=x onerror="window.__pwned=\'' + n + '\'"><svg onload="window.__pwned=\'' + n + '\'"></svg><script>window.__pwned="' + n + '"</script><a href="javascript:window.__pwned=\'' + n + '\'">go</a>';
      const src = [{ host: X("host"), title: X("title"), url: 'https://a.example/"onmouseover="window.__pwned=1' }, { host: "b.example", title: "", url: "javascript:window.__pwned='url'" }, { host: X("host2"), title: "", url: "data:text/html,<script>1</script>" }, { host: "c.example", title: X("title2"), url: "https://c.example/" }];
      const evil = [
        step(X("id"), X("tool"), X("kind"), X("detail"), { label: "Using " + X("label"), at: 1 }),
        step("e2", "web_search", "searching", X("detail2"), { count: X("count"), sources: src, at: 2 }),
        step("e3", "web_extract", "reading", "https://a.example/" + X("path"), { count: 1, sources: src.slice(0, 1), at: 3 }),
        step("e4", "terminal", "running", X("command"), { exit: X("exit"), state: "failed", at: 4 }),
        step("e5", "__proto__", "constructor", X("detail5"), { label: X("label5"), state: X("state"), at: 5 }),
        step("e6", "terminal", "running", X("detail6"), { ms: X("ms"), state: "blocked", at: 6 })
      ];
      // nothing of it is an element, a handler or an address that runs
      const INERT = `(function(){ var bad = []; ["msgs", "agent-hero", "agent-bar", "turn-live", "chat-live"].forEach(function (id) { var box = document.getElementById(id); if (!box) return;
        [].forEach.call(box.querySelectorAll("*"), function (e) { if (/^(img|script|iframe|object)$/i.test(e.tagName)) bad.push(id + ": <" + e.tagName + ">");
          [].forEach.call(e.attributes, function (a) { if (/^on/i.test(a.name)) bad.push(id + ": " + a.name); if (/^(href|src|data-url)$/i.test(a.name) && !/^(#|https?:)/i.test(a.value)) bad.push(id + ": " + a.name + "=" + a.value.slice(0, 40)); }); }); });
        return { bad: bad, ran: window.__pwned || null }; })()`;
      const safe = (r) => !r.bad.length && r.ran === null;
      await begin({ steps: [running(evil[0], 1)], status: X("status") });
      await until("/x(label|detail)/.test((document.querySelector('#msgs .turn-now') || {}).textContent || '')"); await sleep(300);
      let v = await look(), r = await ev(INERT);
      check("on the line: its label, its detail", safe(r) && v.say === "Using " + X("label") && v.on === X("detail"), [v.say, v.on, r]);
      S.poll = { steps: evil, coming: { tool: X("tool"), kind: X("kind"), label: "Using " + X("coming") }, status: X("status") }; await sleep(2600);
      v = await look(); r = await ev(INERT);
      check("in the rows, and a call that is only being written", safe(r) && v.lines === 1 && v.rows.length === 4 && v.say.indexOf("Preparing to use xcoming") === 0, [v, r]);
      S.poll = { steps: evil, status: X("status"), text: X("reply") }; await sleep(900); r = await ev(INERT);
      check("in the words of the reply", safe(r), r);
      S.poll = { state: "approval", approval: { approval_id: X("aid"), command: X("cmd"), description: X("why"), _policy: { reason: X("reason") } }, steps: evil };
      await until("!!document.querySelector('#msgs .approval')"); await sleep(400); r = await ev(INERT); v = await ev("document.querySelector('#msgs .approval code').textContent");
      check("on the approval card: the command reads as it is", safe(r) && v === X("cmd"), [v, r]);
      S.poll = { steps: evil, status: "auto-approved: " + X("note") }; await until("!document.querySelector('#msgs .approval')");
      await finish({ steps: evil, text: X("reply"), reply: X("reply"), steps_dropped: 2 }); v = await look();
      check("the turn still ends: one line, the reply, no figure", !!v.sum && !v.figs && v.said.length === 2, v);
      await click("#msgs .turn-sum"); await sleep(400); r = await ev(INERT); v = await look();
      check("in the folded steps", safe(r) && v.rows.length >= 7, [v.rows.length, r]);
      await ev("([].forEach.call(document.querySelectorAll('#msgs .turn a'), function (a) { a.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); a.click(); }), true)"); await sleep(200);
      const got = await ev("__opened"); r = await ev(INERT);
      check("a source is a link only with a web address, and opens nothing else", safe(r) && got.length === 3 && got.every((u) => /^https:\/\/[ac]\.example\//.test(u)), [got, r]);
      await reload(); await click("#msgs .turn-sum"); await sleep(400); r = await ev(INERT); v = await look();
      check("and after a reload, out of the conversation file", safe(r) && v.rows.length >= 7 && v.said.length === 2, [v.rows.length, r]);
    });

    check("no page error and no dialog", errors.length === 0, errors.slice(0, 3));
    check("hermetic: no request left for any origin but this file's loopback server", blocked.length === 0, blocked.slice(0, 5));
  } finally { B.close(); srv.close(); }
  console.log("TESTS " + pass + " passed " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("FAIL crashed: " + (e && e.stack || e)); console.log("TESTS " + pass + " passed " + (fail + 1) + " failed"); process.exit(1); });
