// t_live_turn_real.js — the live turn on a real clock and with a real layout
// (companion to unit/t_live_turn.js, which pins the words and the logic).
//   * from the send to the reply: one line of 44px with one figure, no label
//     that is gone before it could be read, the approval card at once
//   * the fold when the reply is there: the reader stays where they read, and
//     one at the end stays at the end
//   * no row wider than the page, down to 380px, whatever a step is called
//   * an approval: its buttons do not move, whatever else comes in; the panel
//     never lies over half of them; scrolled away, the strip has a way back
//   * the line that opens the steps from the keyboard, with a visible focus
//   * readable in both themes; Reduce Motion starts nothing
//
//   * Hermetic: the REAL dashboard/index.html and its aux files are served
//     from a 127.0.0.1 server this file starts; fetch is stubbed in the page
//     with a turn that runs on the page's own clock, and every request for any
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

// ---- a turn that runs on the page's clock ------------------------------------
// [from second, what the poll says]; `elapsed` is the page's own time since the send
const FIX = { "/api/onboarding/state": { ok: true, done: true, onboarded: true }, "/api/sessions": { sessions: [], total: 0 }, "/api/actions": { actions: [] } };
const SRC = [{ host: "www.birdlife.org.au", title: "Song", url: "https://www.birdlife.org.au/song" }, { host: "en.wikipedia.org", title: "Zebra finch", url: "https://en.wikipedia.org/wiki/Zebra_finch" }];
const run = (s) => Object.assign({}, s, { ms: null, state: "running", count: undefined, sources: undefined, exit: undefined });
const S1 = { id: "a", tool: "web_search", kind: "searching", label: "Searching the web", detail: "how zebra finches learn their song", at: 0.8, ms: 900, state: "ended", count: 8, sources: SRC };
const S2 = { id: "b", tool: "read_file", kind: "files", label: "Reading", detail: "~/notes/birds.md", at: 1.8, ms: 80, state: "ended" };
const S3 = { id: "c", tool: "terminal", kind: "running", label: "Running", detail: "wc -w draft.md", at: 2.0, ms: 1000, state: "ended", exit: 0 };
const LONG = Array.from({ length: 60 }, (x, i) => "Paragraph " + (i + 1) + " about how a young finch listens first and sings later.").join("\n\n");
const SIX = Array.from({ length: 6 }, (x, i) => ({ host: "site" + i + ".org", title: "", url: "https://site" + i + ".org/" }));
const S0 = Object.assign({}, S1, { id: "z", at: 0.7, ms: 2300, sources: SIX }), CARD = { approval_id: "a1", command: "rm -rf build", description: "recursive delete" };
const SCR = { id: "s", tool: "computer_use", kind: "screen", label: "Using the screen", detail: "click", at: 0.8, ms: 400, state: "ended" };
const SL = Object.assign({}, S1, { detail: "how zebra finches learn their song from an older bird, and what they do when there is none to hear" });
const TURNS = {
  beside: [[0, {}], [0.7, { steps: [run(S0)] }], [0.8, { steps: [run(S0), run(S3)] }], [1.0, { steps: [run(S0), run(S3)], state: "approval", approval: CARD }],
    [3.0, { steps: [S0, run(S3)], state: "approval", approval: CARD, status: "auto-approved: git push" }],
    [4.2, { steps: [S0, run(S3)], state: "approval", approval: CARD, deep: { state: "done", ok: true, text: "A second opinion.\n\nOne more line.", model: "sonnet", ms: 3000 } }]],
  screen: [[0, {}], [0.8, { steps: [run(SCR)] }], [1.6, { steps: [SCR] }], [4.5, { done: true, ok: true, state: "done", text: "Clicked.", reply: "Clicked.", persisted: true, steps: [SCR] }]],
  plain: [[0, {}], [0.8, { steps: [run(S1)] }], [1.7, { steps: [S1] }], [1.8, { steps: [S1, run(S2)] }], [1.9, { steps: [S1, S2] }], [2.0, { steps: [S1, S2, run(S3)] }], [3.0, { steps: [S1, S2, S3] }],
    [3.6, { text: "@grow", steps: [S1, S2, S3] }], [5.4, { done: true, ok: true, state: "done", text: LONG, reply: LONG, persisted: true, steps: [S1, S2, S3] }]],
  list: [[0, {}], [0.6, { text: "Two things:\n\n- one\n- " }], [2.6, { done: true, ok: true, state: "done", text: "Two things:\n\n- one\n- two", reply: "Two things:\n\n- one\n- two", persisted: true }]],
  search: [[0, {}], [0.8, { steps: [run(SL)] }], [2.6, { steps: [SL] }], [2.8, { text: "Young birds listen first.", steps: [SL] }]],
  ask: [[0, {}], [0.8, { steps: [run(S3)] }], [1.0, { steps: [run(S3)], state: "approval", approval: CARD }]]
};
function shim() {
  return `<script>
(function(){
  var q = new URLSearchParams(location.search);
  try { localStorage.clear(); localStorage.setItem("hermes_view","agent"); localStorage.setItem("hermes_theme", q.get("theme") || "dark"); } catch (e) {}
  var F = ${JSON.stringify(FIX)}, TURNS = ${JSON.stringify(TURNS)}, LONG = ${JSON.stringify(LONG)};
  window.__plan = "plain"; window.__t0 = 0;
  function poll() {
    var t = (performance.now() - window.__t0) / 1000, p = null;
    TURNS[window.__plan].forEach(function (x) { if (t >= x[0]) p = [x[0], x[1]]; });
    var o = Object.assign({ ok: true, state: "running", text: "", status: "", approval: null, done: false, reply: "", deep: null, submitted: true, steps: [], coming: null, elapsed: Math.round(t * 10) / 10 }, p[1]);
    if (o.text === "@grow") o.text = LONG.slice(0, Math.round((t - p[0]) / 1.8 * LONG.length) + 1);
    if (o.approval && !window.__askedAt) window.__askedAt = performance.now();
    return o;
  }
  window.fetch = function (u, o) {
    var p = String(u).replace(/^https?:\\/\\/[^/]+/, "").split("?")[0], body;
    if (p === "/api/chat") { window.__t0 = performance.now(); body = { job: "J" }; }
    else if (p === "/api/chat/poll") body = poll();
    else if (p === "/api/chat/stop") { window.__stops = (window.__stops || 0) + 1; body = { ok: true, stopping: true }; }
    else if (p === "/api/history") body = { messages: window.__history || [], title: "", inflight_job: null };
    else if (p === "/api/claude/recent" && window.__talks) body = window.__talks;
    else if (p === "/api/context/turn" && window.__ctx) body = window.__ctx;
    else body = Object.prototype.hasOwnProperty.call(F, p) ? F[p] : { ok: true };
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
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), "hermes-liveturn-chrome-"));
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
async function load(B, base, o) {
  await B.send("Emulation.setDeviceMetricsOverride", { width: o.w, height: o.h || 800, deviceScaleFactor: 1, mobile: false });
  await B.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: o.theme || "dark" }, { name: "prefers-reduced-motion", value: o.reduce ? "reduce" : "no-preference" }] });
  await B.send("Page.navigate", { url: base + "/?theme=" + (o.theme || "dark") });
  for (let i = 0; i < 80; i++) {
    await sleep(250);
    try { if (await evalJSON(B, "!!document.querySelector('#agent-stream .chatcol #msgs') && typeof sendMsg === 'function' && document.readyState === 'complete'")) { await sleep(400); return true; } } catch (e) {}
  }
  return false;
}
// every frame of the turn: what the line says, how high it is, how many figures
const WATCH = `(function(){
  window.__log = []; window.__heard = [];
  var m = document.getElementById("msgs"), last = "";
  (function look(){
    var l = m.querySelector(".turn-now"), h = document.getElementById("turn-live");
    if (h && h.textContent !== last) window.__heard.push(last = h.textContent);
    window.__log.push({ t: performance.now(), say: l ? l.querySelector(".tn-l").textContent : null, sec: l ? l.querySelector(".tn-s").textContent : "", h: l ? l.offsetHeight : 0,
      lines: m.querySelectorAll(".turn-now").length, figs: m.querySelectorAll("canvas").length, card: !!m.querySelector(".approval"), wide: m.scrollWidth - m.clientWidth });
    window.__raf = requestAnimationFrame(look);
  })();
  return true;
})()`;
// runs of one label: [label, ms it stood]
function labels(log) {
  const out = [];
  log.forEach((f) => { const p = out[out.length - 1]; if (p && p[0] === f.say) p[2] = f.t; else { if (p) p[2] = f.t; out.push([f.say, f.t, f.t]); } });
  return out.map((x) => [x[0], Math.round(x[2] - x[1])]);
}
const send = (text) => "(function(){ document.getElementById('input').value = " + JSON.stringify(text) + "; sendMsg(); return true; })()";
const until = async (B, expr, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await evalJSON(B, expr)) return true; await sleep(60); } return false; };
const CONTRAST = `(function(){
  function rgb(c){ var x = document.createElement("canvas").getContext("2d", { willReadFrequently: true }); x.fillStyle = c; x.fillRect(0, 0, 1, 1); return [].slice.call(x.getImageData(0, 0, 1, 1).data, 0, 3); }
  function lum(c){ var a = rgb(c).map(function (v) { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126 * a[0] + .7152 * a[1] + .0722 * a[2]; }
  var bg = "rgb(0,0,0)"; for (var e = document.getElementById("msgs"); e; e = e.parentElement) { var b = getComputedStyle(e).backgroundColor; if (!/, 0\\)$|transparent/.test(b)) { bg = b; break; } }
  return [".tn-l", ".tn-s", ".tn-on", ".turn-sum", ".ts-a", ".ts-on", ".ts-r", ".ts-got.bad", ".ts-src a"].map(function (q) {
    var el = document.querySelector("#msgs " + q); if (!el) return [q, null];
    var a = lum(getComputedStyle(el).color), b = lum(bg); return [q, Math.round((Math.max(a, b) + .05) / (Math.min(a, b) + .05) * 10) / 10, parseFloat(getComputedStyle(el).fontSize)]; });
})()`;

(async function main() {
  console.log("The live turn on a real clock, in headless Chromium (the real index.html)");
  if (typeof WebSocket === "undefined") skipAll("this node has no global WebSocket (needs 22+)");
  const chrome = findChrome();
  if (!chrome) skipAll("no Chromium found (set HERMES_CHROME, or `playwright install chromium`)");
  const srv = await serve(), base = "http://127.0.0.1:" + srv.address().port, B = await openBrowser(chrome), blocked = [];
  try {
    await B.send("Page.enable"); await B.send("Runtime.enable");
    await B.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
    const errors = [];
    B.onEvent((ev) => {
      if (ev.method === "Runtime.exceptionThrown") errors.push(ev.params.exceptionDetails.text + " " + ((ev.params.exceptionDetails.exception || {}).description || ""));
      if (ev.method !== "Fetch.requestPaused") return;
      const u = ev.params.request.url;
      if (u.indexOf(base + "/") === 0 || /^(data|blob|about):/.test(u)) B.send("Fetch.continueRequest", { requestId: ev.params.requestId });
      else { blocked.push(u); B.send("Fetch.failRequest", { requestId: ev.params.requestId, errorReason: "BlockedByClient" }); }
    });

    for (const o of [{ w: 1300, theme: "dark" }, { w: 1300, theme: "light" }, { w: 1300, theme: "dark", reduce: true }]) {
      const label = o.theme + (o.reduce ? ", Reduce Motion" : "");
      console.log("[a turn, " + label + "]");
      if (!(await load(B, base, o))) { check(label + ": loaded", false); continue; }
      await evalJSON(B, WATCH); await evalJSON(B, send("How do zebra finches learn to sing?"));
      const over = await until(B, "!!document.querySelector('#msgs .turn-sum[aria-controls]')", 12000);
      await sleep(700);
      const log = await evalJSON(B, "(cancelAnimationFrame(__raf), __log)"), heard = await evalJSON(B, "__heard"), said = labels(log).filter((x) => x[0]);
      check(label + ": the turn ran to its reply", over && log.length > 60, log.length);
      check(label + ": every state in order, each once", said.map((x) => x[0]).join(" / ") === "Thinking / Searching the web / Searched the web / Running a command / Ran a command / Writing", said);
      check(label + ": none was gone before it could be read (>= 450 ms)", said.slice(0, -1).every((x) => x[1] >= 450), said);
      check(label + ": one line, 44px high, in every frame", log.every((f) => f.lines <= 1 && (!f.lines || f.h === 44)), log.filter((f) => f.lines > 1 || f.lines && f.h !== 44).slice(0, 3));
      const from = log.findIndex((f) => f.lines);          // before it the empty page's own figure
      check(label + ": one figure in every frame with a line, never two, and none after", log.every((f, i) => i < from ? f.figs <= 1 : f.figs === f.lines), log.filter((f, i) => i >= from && f.figs !== f.lines).slice(0, 3));
      check(label + ": nothing wider than the page", log.every((f) => f.wide <= 0), Math.max.apply(null, log.map((f) => f.wide)));
      check(label + ": VoiceOver heard the steps, and no seconds", heard.length === 4 && heard.every((h) => !/\d+s\b/.test(h)), heard);
      const g = await evalJSON(B, `(function(){ var m = document.getElementById("msgs"), t = m.querySelector(".turn"), s = t.querySelector(".turn-sum"), r = m.querySelector(".bubble.bot");
        return { sum: s.innerText, h: t.getBoundingClientRect().height, gap: r.getBoundingClientRect().top - t.getBoundingClientRect().bottom, end: m.scrollHeight - m.scrollTop - m.clientHeight, left: s.getBoundingClientRect().left - r.querySelector(".md").getBoundingClientRect().left,
          dirty: [].filter.call(m.querySelectorAll("*"), function (e) { return /opacity|transform/.test(e.style.cssText); }).map(function (e) { return e.className + " " + e.style.cssText; }) }; })()`);
      check(label + ": one line is left, over the reply, on its edge", g.sum === "Searched the web, read 1 file, ran 1 command, 2s" && g.h <= 28 && g.gap >= 0 && Math.abs(g.left) <= 1, g);
      check(label + ": the reader who followed it is still at the end", g.end <= 2, g.end);
      check(label + ": no style left behind", g.dirty.length === 0, g.dirty);
      // the keyboard
      await evalJSON(B, "(document.querySelector('#msgs .turn-sum').previousElementSibling, document.getElementById('msgs').scrollTop = 0, document.querySelector('#msgs .turn-sum').focus(), true)");
      const press = async () => { await B.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" }); await B.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }); await sleep(350); };
      const k = () => evalJSON(B, "(function(){ var s = document.querySelector('#msgs .turn-sum'), l = s.parentNode.querySelector('.turn-list'), c = getComputedStyle(s); return { exp: s.getAttribute('aria-expanded'), h: l.getBoundingClientRect().height, rows: l.querySelectorAll('.ts').length, links: l.querySelectorAll('a[data-url^=\"https://\"]').length, focus: document.activeElement === s, ring: c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) >= 2, wide: document.getElementById('msgs').scrollWidth - document.getElementById('msgs').clientWidth }; })()");
      await press(); const k1 = await k();
      check(label + ": Enter opens the steps: three, with the two sources as links; the focus stays and shows", k1.exp === "true" && k1.h > 60 && k1.rows === 3 && k1.links === 2 && k1.focus && k1.ring && k1.wide <= 0, k1);
      const cr = await evalJSON(B, CONTRAST);
      check(label + ": every word of it reaches 4.5:1 at 12px or more", cr.filter((x) => x[1] !== null).length >= 5 && cr.every((x) => x[1] === null || x[1] >= 4.5 && x[2] >= 12), cr);
      await press(); const k2 = await k();
      check(label + ": ...and closes them", k2.exp === "false" && k2.h === 0 && k2.focus, k2);
    }

    console.log("[the reader is somewhere else in the reply when it ends]");
    if (await load(B, base, { w: 1300, h: 700 })) {
      await evalJSON(B, send("again"));
      await until(B, "document.querySelector('#msgs .bubble.bot .md') && document.querySelector('#msgs .bubble.bot .md').textContent.length > 2400", 9000);
      const at = "Math.round(document.querySelector('#msgs .bubble.bot .md > :nth-child(6)').getBoundingClientRect().top)";
      await evalJSON(B, "(function(){ var m = document.getElementById('msgs'); m.scrollTop += document.querySelector('#msgs .bubble.bot .md > :nth-child(6)').getBoundingClientRect().top - m.getBoundingClientRect().top - 40; return true; })()"); await sleep(120);
      const y0 = await evalJSON(B, at), hid = await evalJSON(B, "document.querySelector('#msgs .turn').getBoundingClientRect().height");
      await until(B, "!!document.querySelector('#msgs .turn-sum[aria-controls]')", 6000); await sleep(700);
      const y1 = await evalJSON(B, at), h2 = await evalJSON(B, "document.querySelector('#msgs .turn').getBoundingClientRect().height");
      check("the steps above them fold to a line and the words they read do not move", hid - h2 > 40 && Math.abs(y1 - y0) <= 1, { y0, y1, hid, h2 });
    } else check("loaded", false);
    if (await load(B, base, { w: 1300, h: 700 })) {
      await evalJSON(B, send("again"));
      await until(B, "document.querySelector('#msgs .bubble.bot .md') && document.querySelector('#msgs .bubble.bot .md').textContent.length > 2400", 9000);
      await evalJSON(B, "(function(){ document.getElementById('msgs').scrollTop -= 40; return true; })()");
      await until(B, "!!document.querySelector('#msgs .turn-sum[aria-controls]')", 6000); await sleep(700);
      const g = await evalJSON(B, "(function(){ var m = document.getElementById('msgs'); return Math.round(m.scrollHeight - m.scrollTop - m.clientHeight); })()");
      check("one small step up while it is written, and its end does not pull them down", g >= 40, g);
    } else check("loaded", false);

    console.log("[an approval]");
    if (await load(B, base, { w: 1300 })) {
      await evalJSON(B, "(__plan = 'ask', true)"); await evalJSON(B, WATCH); await evalJSON(B, send("clean up"));
      await until(B, "!!document.querySelector('#msgs .approval')", 6000); await sleep(300);
      const r = await evalJSON(B, "(function(){ cancelAnimationFrame(__raf); var c = __log.filter(function (f) { return f.card; })[0]; return { late: Math.round(c.t - __askedAt), say: c.say, sec: c.sec, rows: document.querySelectorAll('#msgs .ts').length, moving: document.getElementById('msgs').getAnimations({ subtree: true }).filter(function (a) { return a.playState === 'running' && a.effect.getComputedTiming().iterations === Infinity; }).length }; })()");
      check("the card is there in the frame after the poll that brought it, with the line that says so", r.late < 120 && r.say === "Waiting for your approval" && r.sec === "", r);
      check("...no step runs beside it and nothing loops", r.rows === 0 && r.moving === 0, r);
    } else check("loaded", false);

    const OK = "(function(){ var b = document.querySelector('#msgs .approval .ok').getBoundingClientRect(); return [Math.round(b.left * 10) / 10, Math.round(b.top * 10) / 10]; })()";
    console.log("[the card waits while other things come in]");
    for (const long of [false, true]) {
      const label = long ? "a full page" : "a short page";
      if (!(await load(B, base, { w: 1300 }))) { check(label + ": loaded", false); continue; }
      if (long) await evalJSON(B, "(function(){ for (var i = 0; i < 6; i++) addBubble(" + JSON.stringify(LONG.slice(0, 900)) + ", i % 2 ? 'bot' : 'user', false); return true; })()");
      await evalJSON(B, "(__plan = 'beside', true)"); await evalJSON(B, send("clean up"));
      await until(B, "!!document.querySelector('#msgs .approval')", 6000); await sleep(700);
      const y = [await evalJSON(B, OK)];
      for (let i = 0; i < 20; i++) { await sleep(200); y.push(await evalJSON(B, OK)); }
      const deep = await evalJSON(B, "!!document.querySelector('#msgs .deepcard')");
      check(label + ": a step beside it ends, a note and Claude's answer come: Approve stays where it is, to the pixel", deep && new Set(y.map(String)).size === 1, [deep, [...new Set(y.map(String))]]);
      if (long) {
        const far = await evalJSON(B, "(async function(){ var m = document.getElementById('msgs'), n = document.getElementById('ag-note'), was = n.hidden; m.scrollTop = 0; await new Promise(function (r) { setTimeout(r, 300); }); return [was, n.hidden, n.innerText]; })()");
        const back = await evalJSON(B, "(async function(){ (document.querySelector('#ag-note button') || document.body).click(); await new Promise(function (r) { setTimeout(r, 300); }); var c = document.querySelector('#msgs .approval').getBoundingClientRect(), m = document.getElementById('msgs').getBoundingClientRect(); return [c.top >= m.top && c.bottom <= m.bottom, document.getElementById('ag-note').hidden, document.activeElement.id]; })()");
        check("scrolled out of sight: the strip says so and is the way back, which presses nothing", far.join() === "true,false,Waiting for your approval" && back.join() === "true,true,input", [far, back]);
      }
    }

    console.log("[the panel over the page]");
    for (const [w, h] of [[1180, 738], [900, 600], [738, 492]]) {
      if (!(await load(B, base, { w, h }))) { check(w + ": loaded", false); continue; }
      const top = (q) => "(function(){ var e = document.querySelector('" + q + "'), r = e && e.getBoundingClientRect(); if (!r || !r.width) return null; var t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e.contains(t); })()";
      await evalJSON(B, "(document.getElementById('ag-railbtn').click(), __plan = 'ask', true)");
      const idle = await evalJSON(B, top("#ag-stop")); await evalJSON(B, send("clean up")); await sleep(500);
      const y = "Math.round(document.getElementById('ag-stop').getBoundingClientRect().top)", y0 = await evalJSON(B, y);
      const run1 = [await evalJSON(B, top("#ag-stop")), await evalJSON(B, "document.querySelector('#agent-rail').classList.contains('open')")];
      check(w + "px: it lies on the composer's Stop, and has one of its own only while a turn runs", idle === null && run1.join() === "true,true", [idle, run1]);
      await until(B, "!!document.querySelector('#msgs .approval')", 6000); await sleep(500);
      const free = [await evalJSON(B, top(".approval .ok")), await evalJSON(B, top(".approval .no, .approval button:not(.ok)")), await evalJSON(B, "document.querySelector('#agent-rail').classList.contains('open')")];
      check(w + "px: a card comes: the panel goes, and both answers are in reach", free.join() === "true,true,false", free);
      await evalJSON(B, "(document.getElementById('ag-railbtn').click(), true)"); await sleep(500);
      const over = [await evalJSON(B, top(".approval .ok")), await evalJSON(B, top(".approval button:not(.ok)")), await evalJSON(B, top("#ag-stop"))];
      check(w + "px: opened over it, neither answer is in reach; Stop is", over.join() === "false,false,true", over);
      const y1 = await evalJSON(B, y);
      check(w + "px: ...where it was before the card", y0 > 0 && y1 === y0, [y0, y1]);
      const hit = await evalJSON(B, "(function(){ var s = document.getElementById('side-toggle').getBoundingClientRect(); return [].filter.call(document.querySelectorAll('#agent-rail .railtabs b'), function (b) { var r = b.getBoundingClientRect(); return r.left < s.right && r.right > s.left && r.top < s.bottom && r.bottom > s.top; }).length; })()");
      check(w + "px: ...and its tabs are clear of the sidebar's button", hit === 0, hit);
      await evalJSON(B, "(document.getElementById('msgs').scrollTop = 0, document.querySelector('#ag-s2 button').click(), true)"); await sleep(500);
      const to = [await evalJSON(B, top(".approval .ok")), await evalJSON(B, "document.querySelector('#agent-rail').classList.contains('open')")];
      check(w + "px: ...its sentence goes to the card: the panel is gone, the answers in reach", to.join() === "true,false", to);
      await evalJSON(B, "(document.getElementById('ag-railbtn').click(), true)"); await sleep(500);
      await evalJSON(B, "((document.getElementById('ag-stop') || document.body).click(), true)"); await sleep(200);
      const st = await evalJSON(B, "[window.__stops, document.getElementById('ag-stop').getAttribute('aria-disabled'), document.getElementById('stopbtn').getAttribute('aria-disabled')]");
      check(w + "px: ...and it is the composer's Stop: one request, both stopping", st.join() === "1,true,true", st);
    }

    console.log("[Stop in the panel stays where it is]");
    for (const [w, h] of [[900, 600], [738, 492]]) {
      if (!(await load(B, base, { w, h }))) { check(w + ": loaded", false); continue; }
      const at = "(function(){ var r = document.getElementById('ag-stop').getBoundingClientRect(); return r.width ? [r.left + r.width / 2, r.top + r.height / 2] : null; })()";
      const says = "document.getElementById('ag-s1').textContent + '|' + (document.getElementById('ag-s2').textContent ? 1 : 0)";
      await evalJSON(B, "(document.getElementById('ag-railbtn').click(), __plan = 'search', window.__ys = {}, (function look(){ var p = " + at + "; if (p) (__ys[" + says + "] = __ys[" + says + "] || {})[Math.round(p[1])] = 1; requestAnimationFrame(look); })(), true)");
      await evalJSON(B, send("how do finches learn")); await until(B, says + " === 'Searching the web|1'", 4000);
      // two rows for the foot come during the turn: the context chip, the first dialogue with Claude
      const more = "['ctx-chip', 'ag-deepbtn'].map(function (i) { var e = document.getElementById(i); return e && e.getClientRects().length ? 1 : 0; }).join('')", none = await evalJSON(B, more);
      await evalJSON(B, "(hermesContext.renderChip(window.__ctx = { ok: true, found: true, prompt_tokens: 24100, cache_pct: 95, prefill_s: 1, window: 262144, pct_of_window: 9 }), window.__talks = { ok: true, calls: [{ id: 1, ts: 1, task: 'x', text: 'y' }] }, __agentTest.loadClaudeRecent().then(function () { return 1; }))");
      await sleep(300);
      const p = await evalJSON(B, at);
      await until(B, says + " === 'Writing|0'", 5000); await sleep(300);
      const ys = await evalJSON(B, "[Object.keys(__ys).length, Object.keys(__ys).map(function (k) { return Object.keys(__ys[k]).join('/'); }).filter(function (y, i, a) { return a.indexOf(y) === i; }), __ys]");
      check(w + "px: one place, whatever the line says and however long", ys[0] >= 3 && ys[1].join() === String(Math.round(p[1])), ys);
      for (const type of ["mousePressed", "mouseReleased"]) await B.send("Input.dispatchMouseEvent", { type, x: p[0], y: p[1], button: "left", clickCount: 1 });
      await sleep(200);
      check(w + "px: a press where it was during the search, after the search ended, stops the turn", await evalJSON(B, "window.__stops || 0") === 1);
      const held = await evalJSON(B, more); await evalJSON(B, "(__plan = 'plain', __t0 = performance.now() - 9000, true)"); await until(B, "document.getElementById('ag-stop').hidden", 4000); await sleep(100);
      const then = await evalJSON(B, more);
      check(w + "px: ...and what came for the foot meanwhile waits for the turn's end, then shows", none + held + then === "000011", [none, held, then]);
    }

    console.log("[quiet marks]");
    if (await load(B, base, { w: 1300 })) {
      await evalJSON(B, "(__plan = 'screen', window.__dots = [], setInterval(function () { __dots.push(document.getElementById('ag-railbtn').hasAttribute('data-cue') ? 1 : 0); }, 50), true)"); await evalJSON(B, send("click it"));
      await until(B, "!!document.querySelector('#msgs .turn-sum[aria-controls]')", 9000); await sleep(900);
      const runs = (await evalJSON(B, "__dots")).join("").replace(/(.)\1+/g, "$1"), c = await evalJSON(B, "(function(){ var b = document.getElementById('ag-railbtn'); b.setAttribute('data-cue', 'screen'); var x = getComputedStyle(b, '::after').backgroundColor; b.removeAttribute('data-cue'); var p = document.createElement('i'); document.body.appendChild(p); p.style.background = 'var(--bad)'; var y = getComputedStyle(p).backgroundColor; p.remove(); return [x, y]; })()");
      check("the panel's mark for the screen comes on once and goes with the turn, and is not the colour of a fault", runs === "010" && c[0] !== c[1], [runs, c]);
      const g = await evalJSON(B, `(function(){ var b = addBubble("First line that goes on for quite a while, to the very end of the column and further, so that it breaks.\\n\\nLast line.", "bot", true), n = addBubble("next", "user", false), h0 = b.getBoundingClientRect().height;
        var c = b.querySelector(".msg-copy").getBoundingClientRect(), t = b.querySelector(".md").getBoundingClientRect(), u = n.getBoundingClientRect(); return [Math.round(c.top - t.bottom), Math.round(u.top - c.bottom)]; })()`);
      check("Copy is under the reply, on no word of it, and above the next message", g[0] >= 0 && g[1] >= 0, g);
      const src = await evalJSON(B, "(function(){ var s = " + JSON.stringify(S0) + ", d = document.createElement('div'); d.innerHTML = '<ol class=\"turn-list\">' + stepHTML(s) + '</ol>'; document.getElementById('msgs').appendChild(d); return ['turn live', 'turn'].map(function (c) { d.className = c; return [].filter.call(d.querySelectorAll('.ts-src>*'), function (e) { return e.offsetWidth; }).map(function (e) { return e.innerText; }).join(' ') + ' ' + getComputedStyle(d.querySelector('.ts-src a')).textDecorationLine; }); })()");
      check("six sources: three and +3 while it runs, all six when it is opened, none underlined at rest", src.join("|") === "site0.org site1.org site2.org +3 none|site0.org site1.org site2.org site3.org site4.org site5.org none", src);
      const page = await evalJSON(B, "(function(){ var d = document.createElement('div'); d.className = 'turn'; d.innerHTML = '<ol class=\"turn-list\">' + stepHTML({ id: 'p', tool: 'web_extract', kind: 'reading', detail: 'site0.org', at: 1, ms: 900, state: 'ended', count: 1, sources: [" + JSON.stringify(SIX[0]) + "] }) + '</ol>'; document.getElementById('msgs').appendChild(d); var a = d.querySelector('a.ts-on'), line = function () { return getComputedStyle(a).textDecorationLine; }, o = [line()]; a.focus({ focusVisible: true }); o.push(line()); return o; })()");
      await evalJSON(B, "(__plan = 'list', true)"); await evalJSON(B, send("list them"));
      const li = "[].map.call([...document.querySelectorAll('#msgs .bubble.bot .md')].pop().querySelectorAll('li'), function (e) { return e.textContent; }).join()";
      await until(B, li + " !== ''", 5000); const l0 = await evalJSON(B, li); await until(B, li + " === 'one,two'", 5000);
      check("a list that is being written has no bullet before its words", l0 === "one" && await evalJSON(B, li) === "one,two", l0);
      check("a page that was read: its name is underlined only when the pointer or the keyboard is on it", page.join() === "none,underline", page);
    } else check("loaded", false);

    for (const w of [900, 420, 380]) {
      console.log("[" + w + "px, long names]");
      if (!(await load(B, base, { w, theme: "light" }))) { check(w + ": loaded", false); continue; }
      const g = await evalJSON(B, `(function(){
        var m = document.getElementById("msgs"), long = "~/projects/site/src/components/navigation/a-rather-long-name-without-a-break-for-a-menu-button.tsx", base = { at: 1, ms: 1200, state: "ended" };
        addBubble("hello", "user", false); var b = addBubble("", "bot", false); b.innerHTML = "";
        var f = turnFold([Object.assign({ id: "1", tool: "write_file", kind: "editing", detail: long }, base), Object.assign({ id: "2", tool: "web_search", kind: "searching", detail: "how do zebra finches learn their song in the first ninety days", count: 8, sources: [1,2,3,4,5,6,7,8].map(function (n) { return { host: "a-long-host-name-" + n + ".example.org", title: "t", url: "https://a-long-host-name-" + n + ".example.org/x" }; }) }, base),
          Object.assign({}, base, { id: "3", tool: "terminal", kind: "running", detail: "python3 report.py --quarter 4 --out /tmp/a/very/long/path/that/goes/on.pdf", state: "failed", exit: 2 }), Object.assign({ id: "4", tool: "mcp__linear__list_issues", kind: "other", label: "Using linear list issues", detail: "open" }, base)], { open: true });
        m.insertBefore(f, b); var l = nowLine(); l.set({ fig: "editing", ic: "edit", say: "Editing a file", on: long, mono: true, secs: function () { return 75; } }); l.put(b);
        var box = m.getBoundingClientRect(), over = [].filter.call(m.querySelectorAll(".turn *, .turn-now *"), function (e) { var r = e.getBoundingClientRect(); return r.width && (r.right > box.right + .5 || r.left < box.left - .5); }).map(function (e) { return e.className; });
        var on = l.el.querySelector(".tn-on"), out = { wide: m.scrollWidth - m.clientWidth, page: document.documentElement.scrollWidth - innerWidth, over: over, h: l.el.offsetHeight, cut: on.scrollWidth > on.clientWidth, ell: getComputedStyle(on).textOverflow, sec: l.el.querySelector(".tn-s").textContent,
          got: [].map.call(f.querySelectorAll(".ts"), function (r) { var a = r.querySelector(".ts-a").getBoundingClientRect(), g = r.querySelector(".ts-r").getBoundingClientRect(); return g.width > 0 && (g.left >= a.right - .5 || g.top >= a.bottom - .5); }) };
        l.end(); return out; })()`);
      check(w + "px: nothing sticks out, no sideways scroll", g.wide <= 0 && g.page <= 0 && !g.over.length, g);
      check(w + "px: the line stays 44px and cuts a long name with an ellipsis, not the seconds", g.h === 44 && g.ell === "ellipsis" && g.sec === "1m 15s" && (w > 700 || g.cut), g);
      check(w + "px: a result never lies over the words", g.got.every(Boolean), g.got);
    }
    check("no page error", errors.length === 0, errors.slice(0, 3));
    check("hermetic: no request left for any origin but this file's loopback server", blocked.length === 0, blocked.slice(0, 5));
  } finally { B.close(); srv.close(); }
  console.log("TESTS " + pass + " passed " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("FAIL crashed: " + (e && e.stack || e)); console.log("TESTS " + pass + " passed " + (fail + 1) + " failed"); process.exit(1); });
