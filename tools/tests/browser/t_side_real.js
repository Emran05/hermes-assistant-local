// t_side_real.js — the REAL index.html with its one sidebar, in headless
// Chromium: does it hold still, and can every control in the window's top row
// be pressed?
//
// The unit tier has no layout (t_side_window.js runs aux_window.js on boxes its
// author wrote). What is pinned here is what a real engine lays out, at the
// four window sizes that matter — 1440x900 (the default), 1180x738 and 738x492
// (1440x900 and 900x600 at 122% zoom) and 900x600 (the smallest
// window) — on the Hub, Agent and Settings, sidebar open and closed (open is
// beside the page from 1000px on, over it below that):
//   * nothing scrolls sideways;
//   * closed, nothing of the sidebar is left to see, to press, to tab to or to
//     hear; its button stays, in one place on every page, open and closed;
//   * its rows keep their x and y from page to page;
//   * every page's first row is the window's top 52px, a bar with its own ground
//     from edge to edge, and the button never lies on its words or controls;
//   * that button and everything in the row have their middle on the row's own
//     (y=26), in full screen too; where the window has no buttons of its own
//     (full screen, a browser) the button's icon, open, is on the line of the
//     icons under it;
//   * it slides by transform and opacity alone, with no line wrapping anew on
//     the way, and leaves nothing behind;
//   * nothing to press or read under the window's own buttons (x<73, y<27);
//   * what is read keeps its place when the sidebar opens and closes, a jump in
//     Settings ends where it went, and its search results can all be reached;
//   * a reply being written leaves its reader's place and selection alone, and
//     an approval is drawn whole, last, with its buttons in view and at rest;
//   * the shell starts a window drag on any press in the top row that
//     aux_window.js did not list, BEFORE the page hears of it (app/main.swift),
//     so everything that takes a press there must be inside a rectangle it
//     posted: hit-tested point by point against the last report, on each page
//     and with a pop-out and a full-window sheet open. And some of the row must
//     stay free, or the window cannot be moved.
//
//   * Hermetic: no dashboard, no model, no real /api: this file serves the real
//     dashboard/index.html, the aux_*.js and vendor/ files from the repo and
//     answers /api/* from a table, on a 127.0.0.1 port of its own.
//   * Needs, and SKIPs without: the vendored libraries, a Chromium
//     (HERMES_CHROME, or the one Playwright installs) and a node with a global
//     WebSocket (22+). No Playwright needed.
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const cp = require("child_process");

const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const DASH = path.join(REPO, "dashboard");
const NEED = ["index.html", "aux_window.js", "aux_agent.js", "aux_settings_shell.js", "vendor/motion/motion-14.6.0.min.js"];
const SIZES = [[1440, 900], [1180, 738], [900, 600], [738, 492]];
const PAGES = ["hub", "agent", "mind"];

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log("  ok   " + name); } else { fail++; console.log("  FAIL " + name + (extra === undefined ? "" : "  <- " + (typeof extra === "string" ? extra : JSON.stringify(extra)).slice(0, 700))); }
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

// ---- the dashboard's API, as a table: long lists and long names on purpose ---
const NOW = Math.floor(Date.now() / 1000);
const SESSIONS = [];
for (let i = 0; i < 40; i++) SESSIONS.push({ id: "chat-" + i, title: ["Weather this weekend in Boston", "Draft the lease reply", "What changed in the recorder", "Plan my day"][i % 4] + " " + (i + 1), ts: NOW - i * 5400, count: 4, pinned: i < 2 });
const IDS = ["system", "worldclock", "notes", "quicklinks", "agent_pulse", "reminders"];
const WIDGETS = {};
IDS.forEach((id, i) => { WIDGETS[id] = { meta: { title: "W " + id, size: i < 2 ? "wide" : "s", cat: "info" }, data: id === "system" ? { cpu_pct: 20, ram_pct: 50, disk_pct: 70 } : {} }; });
const API = {
  "/api/hub": { order: IDS, widgets: WIDGETS, model_online: true },
  "/api/catalog": { catalog: IDS.map((id) => ({ id, title: "W " + id, cat: "info", size: "s" })) },
  "/api/sys": { cpu_pct: 33, ram_pct: 44, disk_pct: 55 },
  "/api/capabilities": { skills: { total: 1, categories: [], items: [] }, memory: { count: 0, facts: [] },
    insights: { sessions: 1, tool_calls: 1, messages: 1, input_tokens: 1, output_tokens: 1, by_day: [], platforms: [] } },
  "/api/models": { models: [{ id: "org/a-rather-long-model-name-27B-4bit", label: "A rather long model name 27B", active: true, downloaded: true, ram: 19, fit: "ok" }], active: "org/a-rather-long-model-name-27B-4bit", online: true },
  "/api/onboarding/state": { ok: true, done: true, onboarded: true, sysinfo: {}, detect: {}, recommendation: {}, prefs: {} },
  "/api/sessions": { sessions: SESSIONS, total: 40 },
  "/api/history": { messages: [{ role: "user", text: "What is on today?" }, { role: "bot", text: "Two things." }] },
  "/api/actions": { actions: [{ label: "Plan my day", prompt: "x" }, { label: "Catch me up on news", prompt: "x" }] },
  "/api/access": { dirs: [] },
  "/api/expand": { title: "System", rich: true, cpu_pct: 20 }
};

// Settings, as it is: five models with their figures, eighteen toolsets, the
// lines of Dictation. SLOW holds an answer back that many ms
const SLOW = {};
const M5 = [["Qwen3.6-35B-A3B", 63, 23, 10], ["Qwen3.8-27B", 36, 25, 24], ["Qwen3.5-9B", 44, 12, 12], ["DeepSeek-V4-Pro-Qwen3.5-9B Heretic", 43, 9.8, 6], ["Qwen3.8-27B Uncensored", 18, 25, 25]];
const est = (m) => ({ decode_turn_tps: m[1], resident_gb: m[2], prefill_s: m[3], turn_ctx: 25000, basis: { decode: "formula", resident: "formula", prefill: "formula" },
  range: { decode: [m[1] * .8, m[1] * 1.2], resident: [m[2] * .9, m[2] * 1.1], prefill: [m[3] * .8, m[3] * 1.2] } });
const plan = (i, kind, label) => ({ kind, label, primary: { id: "org/m" + i, label: M5[i][0], downloaded: true, verified: i < 3, uncensored: i > 2, fit: "ok" }, background: null, downloaded: true, download_gb: 0, disk_ok: true, verdict: "fits",
  verified: i < 3, uncensored: i > 2, badges: [], notes: [], why: "Fits (" + M5[i][2] + " of 48 GB): ~" + M5[i][1] + " tok/s in a typical 25K-token turn, first reply after wake ~" + M5[i][3] + " s. It keeps enough room for the Mac itself and a browser.",
  summary: { decode_turn_tps: M5[i][1], prefill_s: M5[i][3] }, estimates: { primary: est(M5[i]), background: null } });
const SET = {
  "/api/models": { models: M5.map((m, i) => ({ id: "org/m" + i, label: m[0], ram: m[2], fit: "ok", downloaded: true, active: i === 3, verified: i < 3, uncensored: i > 2 })), active: "org/m3", online: true, mem: { machine_gb: 64 }, disk_free_gb: 300, disk_headroom_gb: 5 },
  "/api/advisor/state": { ok: true, hw: { supported: true, ram_gb: 64, disk_free_gb: 300, form: "laptop", chip: { brand: "Apple M5 Max" }, power: {}, gpu_budget: {} }, limits: { limit_gb: 48, note: "Hermes caps model memory at 50 GB", formula: "min(GPU 51.8, soft 50 - 2, RAM 64 - reserve 6) = 48.0 GB" }, formulas: {}, prefix: {},
    answers: { uses: ["chat", "agent"], priority: "balanced", power: "ac", uncensored_ack: false, saved_at: 1 },
    questions: { uses: [["chat", "Everyday chat and writing"], ["agent", "Getting things done on this Mac"], ["code", "Coding help"], ["docs", "Long documents and big files"], ["vision", "Screenshots and images"]].map((u) => ({ key: u[0], label: u[1] })), priorities: ["faster", "balanced", "best"], powers: ["ac", "battery"], power_asked: true, uncensored_ack_text: "ack" },
    current: { active: "org/m3", background: null, plan: plan(3, "current", "What you run now") }, models: M5.reduce((o, m, i) => { o["org/m" + i] = est(m); return o; }, {}),
    result: { recommended: plan(0, "recommended", "Recommended"), alternatives: [plan(1, "alternative", "Better answers"), plan(2, "alternative", "Lighter on battery")], wont: [], notes: ["The background lane is not running, so its memory is not counted here."], relaxed: [], current: null, lane: {} } },
  "/api/prompt/budget": { ok: true, profile: "full", current: { est_tokens: 18000, est_seconds: 22.9, tool_count: 46, tools_json_bytes: 90000 }, prompt_size: {}, lean_profile: ["t0"], focused_profile: ["t0", "t1"], restart_note: "New conversations pick this up immediately.",
    toolsets: Array.from({ length: 18 }, (x, i) => ({ key: "t" + i, label: ["Files", "Terminal & Processes", "Web Search & Scraping", "Task Planning"][i % 4] + " " + i, bytes: 9000 - i * 400, tools: 1 + i % 4, enabled: true, tool_names: ["read_file", "write_file", "search_files", "patch", "process_list"].slice(0, 2 + i % 4) })),
    profiles: [{ key: "full", label: "Full", est_tokens: 18000, est_seconds: 22.9 }, { key: "focused", label: "Focused", est_tokens: 12000, est_seconds: 16.8, pct_saved: 35 }] },
  "/api/tool/budget": { ok: true, installed: true, enabled_in_config: true, restart_required: false, settings: { enabled: true, max_chars: 24000, spill: true }, est_tokens: 6667, pct_window: 10.2,
    choices: [8000, 16000, 24000, 48000].map((c) => ({ chars: c, est_tokens: Math.round(c / 3.6), pct_window: 5 })), stats: { today: { calls: 0 }, last: null }, observed: true },
  "/api/dictation": { ok: true, running: true, install: { built: true }, status: {}, today: {}, recent: [], settings: { cleanup: "rules", keep_history: false, history_days: 7, dictionary: { teh: "the" }, app_styles: {} } }
};
function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const u = req.url.split("?")[0];
      const send = (type, b) => { res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" }); res.end(b); };
      if (u.startsWith("/api/")) { req.resume(); return setTimeout(() => send("application/json", JSON.stringify(API[u] || { ok: true })), SLOW[u] || 0); }
      if (u === "/" || u === "/index.html") return send("text/html; charset=utf-8", fs.readFileSync(path.join(DASH, "index.html")));
      if (/^\/vendor\/(motion|gsap|anime)\/[A-Za-z0-9._-]+\.js$/.test(u) || /^\/(aux_[a-z_]+|expand)\.js$/.test(u)) {
        try { return send("application/javascript", fs.readFileSync(path.join(DASH, u))); } catch (e) {}
      }
      res.writeHead(404); res.end();
    });
    srv.listen(0, "127.0.0.1", () => resolve(srv));
  });
}

// before any page script: the shell's bridge (it only records), and a note on
// every element that is given a press handler of its own
const BEFORE = `(function(){
  window.__posts=[];window.__loop=0;
  addEventListener('error',function(e){if(/ResizeObserver/.test(e.message))window.__loop++;});
  window.webkit={messageHandlers:{hermesWindow:{postMessage:function(m){window.__posts.push(JSON.parse(JSON.stringify(m)));}}}};
  var add=EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener=function(t){
    if(/^(click|dblclick|mousedown|pointerdown)$/.test(t)&&this.nodeType===1)this.__press=true;
    return add.apply(this,arguments);};
})()`;

async function openPage(chrome, base) {
  const port = 9300 + Math.floor(Math.random() * 600);
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), "hermes-side-chrome-"));
  // anything that is not loopback goes to a dead proxy: the page cannot reach the network
  const args = ["--no-sandbox", "--disable-gpu", "--no-first-run", "--hide-scrollbars", "--remote-debugging-port=" + port, "--user-data-dir=" + prof,
    "--window-size=1440,900", "--proxy-server=http://127.0.0.1:9"];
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
  let id = 0; const pend = {}; const errs = [];
  ws.addEventListener("message", (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id]; }
    else if (d.method === "Runtime.exceptionThrown") {
      const x = d.params.exceptionDetails;
      errs.push(String((x.exception && x.exception.description) || x.text).split("\n").slice(0, 2).join(" ").slice(0, 240));
    }
  });
  const send = (method, params) => new Promise((r) => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
  await send("Page.enable"); await send("Runtime.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: BEFORE });
  const ev = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result && r.result.exceptionDetails) throw new Error("page: " + JSON.stringify((r.result.exceptionDetails.exception && r.result.exceptionDetails.exception.description) || r.result.exceptionDetails.text));
    return r.result && r.result.result && r.result.result.value;
  };
  const until = async (expr, ms) => {
    const t0 = Date.now();
    while (Date.now() - t0 < (ms || 5000)) { try { if (await ev(expr)) return true; } catch (e) {} await sleep(40); }
    return false;
  };
  const move = (x, y) => send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  const press = async (x, y, n) => {              // n: 2 is the second press of a double click
    if (!n) { await move(x, y); await sleep(60); }
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: n || 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: n || 1 });
  };
  const chord = async () => {            // Control+Command+S
    const k = { key: "s", code: "KeyS", windowsVirtualKeyCode: 83, nativeVirtualKeyCode: 83, modifiers: 6 };
    await send("Input.dispatchKeyEvent", Object.assign({ type: "rawKeyDown" }, k));
    await send("Input.dispatchKeyEvent", Object.assign({ type: "keyUp" }, k));
  };
  const KEYS = { Tab: 9, Escape: 27, Enter: 13 };
  const key = async (name, shift) => {
    const k = { key: name, code: name, windowsVirtualKeyCode: KEYS[name], nativeVirtualKeyCode: KEYS[name], modifiers: shift ? 8 : 0 };
    if (name === "Enter") k.text = "\r";
    await send("Input.dispatchKeyEvent", Object.assign({ type: name === "Enter" ? "keyDown" : "rawKeyDown" }, k));
    await send("Input.dispatchKeyEvent", Object.assign({ type: "keyUp" }, k)); await sleep(30);
  };
  const size = (w, h) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  const still = (on) => send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: on ? "reduce" : "no-preference" }] });
  // what a screen reader is told is there: every name in the page's tree
  const heard = async () => {
    const r = await send("Accessibility.getFullAXTree");
    return ((r.result && r.result.nodes) || []).filter((n) => !n.ignored && n.name && n.name.value).map((n) => n.role.value + ":" + n.name.value);
  };
  const goto = async (w, h) => {
    await size(w, h);
    await send("Page.navigate", { url: base + "/" });
    return until("document.readyState==='complete'&&!!window.hermesSide&&!!document.getElementById('view-agent')&&!!document.getElementById('set-panels')&&" +
      "document.querySelectorAll('#wgrid .w').length>=4", 20000);
  };
  const close = () => {
    try { ws.close(); } catch (e) {}
    try { proc.kill(); } catch (e) {}
    try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) {}
  };
  return { ev, until, move, press, chord, key, size, still, heard, goto, close, errs };
}

// ---- measured in the page ---------------------------------------------------
// what a press at a point would act on, judged without aux_window.js's own list
const LIB = `(function(){
  if(window.__side)return;
  const NAT='a,button,input,select,textarea,summary,label,[role=button],[role=tab],[role^=menuitem],[role=option],[role=switch],[role=radio],[role=checkbox],[role=link],[contenteditable=true],[draggable=true]';
  const name=n=>n.id?'#'+n.id:n.tagName.toLowerCase()+'.'+String(n.getAttribute('class')||'').split(' ')[0]+(n.textContent?' "'+n.textContent.trim().slice(0,24)+'"':'');
  const shown=e=>!!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden';
  const box=e=>{const r=e.getBoundingClientRect();return {x:r.left,y:r.top,r:r.right,b:r.bottom,w:r.width,h:r.height};};
  function takes(el){
    for(let n=el;n&&n!==document.body;n=n.parentElement){
      // a sheet that spans the window is its top row's ground, as the page is
      if(n.matches('[role=dialog]')&&n.getBoundingClientRect().width>=innerWidth)return null;
      if(n.matches(NAT)||n.matches('[role=dialog],[role=menu],[role=listbox]'))return n;
      const r=n.getBoundingClientRect();
      if(r.width<=520&&r.height<=64&&!n.matches('.pstrip,.side-top,header')&&(n.__press||typeof n.onclick==='function'||n.tabIndex>=0))return n;
    }
    return /pointer|text|grab/.test(getComputedStyle(el).cursor)?el:null;
  }
  const last=()=>__posts[__posts.length-1]||{band:{x:0,y:0,w:0,h:0},nodrag:[]};
  const inside=(r,x,y)=>x>=r.x&&x<r.x+r.w&&y>=r.y&&y<r.y+r.h;
  const drags=(x,y)=>{const m=last();return inside(m.band,x,y)&&!m.nodrag.some(r=>inside(r,x,y));};
  const strip=()=>[...document.querySelectorAll('.stage>:not([hidden]) .pstrip')].find(shown)||null;
  // every point of the top row: controls the shell would drag instead of press,
  // controls under the window's buttons, and the longest free run on its line
  function row(){
    const dead={},under={};let run=0,free=0;
    for(let x=1;x<innerWidth;x+=3){
      run=drags(x,LINE)&&x>73?run+3:0;free=Math.max(free,run);
      for(let y=1;y<52;y+=3){
        const el=document.elementFromPoint(x,y),t=el&&takes(el);if(!t)continue;
        if(drags(x,y))dead[name(t)]=[x,y];
        if(x<73&&y<27)under[name(t)]=[x,y];
      }}
    return {dead,under,free,band:last().band,n:last().nodrag.length};
  }
  // the words and pictures of el, as boxes: only the part that is painted (a
  // line cut with an ellipsis ends where its box ends)
  function cut(e,q){
    let c={x:q.left,y:q.top,r:q.right,b:q.bottom};
    for(let n=e;n&&n!==document.body;n=n.parentElement){
      if(getComputedStyle(n).overflowX==='visible')continue;
      const o=box(n);c={x:Math.max(c.x,o.x),y:Math.max(c.y,o.y),r:Math.min(c.r,o.r),b:Math.min(c.b,o.b)};}
    return c;
  }
  function ink(el){
    const out=[],w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    while(w.nextNode()){const t=w.currentNode;if(!t.data.trim()||!shown(t.parentElement))continue;
      const r=document.createRange();r.selectNodeContents(t);for(const q of r.getClientRects()){const c=cut(t.parentElement,q);if(c.r-c.x>1&&c.b-c.y>1)out.push([t.data.trim().slice(0,24),c]);}}
    el.querySelectorAll('svg,button,input,.pdot').forEach(e=>{if(shown(e)){const q=box(e);if(q.w>1&&q.h>1)out.push([name(e),q]);}});
    return out;
  }
  // the middle of the 52px row: what in it, the Agent page's panel button and
  // its tabs included, has its own a pixel or more off that
  const LINE=26;
  function off(){
    const s=strip(),t=[...document.querySelectorAll('#agent-rail .railtabs,#ag-railbtn')].filter(e=>shown(e)&&box(e).y<52),tg=document.getElementById('side-toggle');
    return [[name(tg),box(tg)],...(s?ink(s):[]),...t.flatMap(e=>[[name(e),box(e)],...ink(e)])].filter(q=>Math.abs((q[1].y+q[1].b)/2-LINE)>=1).map(q=>q[0]+' '+(q[1].y+q[1].b)/2);
  }
  const hit=(a,b)=>a.x<b.r-.5&&b.x<a.r-.5&&a.y<b.b-.5&&b.y<a.b-.5;
  function measure(){
    const s=strip(),tg=document.getElementById('side-toggle'),t=box(tg),side=box(document.getElementById('side'));
    const wide=[document.documentElement,document.body,document.querySelector('.deck'),document.querySelector('.stage>:not([hidden])'),...document.querySelectorAll('#side,#side-slot,#side-slot *')]
      .filter(e=>shown(e)&&e.scrollWidth>e.clientWidth+1&&(e===document.documentElement||/auto|scroll/.test(getComputedStyle(e).overflowX))).map(e=>name(e)+' '+e.scrollWidth+'>'+e.clientWidth);
    const mid=e=>{const b=e&&shown(e)&&box(e);return b?[Math.round(b.x+b.w/2),Math.round(b.y+b.h/2)]:null;};
    const at=e=>{const b=e&&shown(e)&&box(e);return b?[Math.round(b.x),Math.round(b.y),Math.round(b.h)]:null;};
    const rows={};['tab-hub','tab-agent','tab-mind','model-pill'].forEach(i=>{const e=document.getElementById(i);rows[i]=[at(e),mid(e&&(i==='model-pill'?document.getElementById('p-model'):e.querySelector('svg')))];});
    return {wide,rows,side:[side.x,side.y,side.w,side.b],page:document.documentElement.dataset.page,open:document.documentElement.dataset.side,
      icons:[...document.querySelectorAll('#set-rail .set-item')].filter(shown).map(e=>mid(e.querySelector('svg'))).filter(Boolean).map(p=>p[0]),
      strip:s&&{name:name(s),box:box(s),over:ink(s).filter(q=>hit(q[1],t)).map(q=>q[0]),out:ink(s).filter(q=>q[1].r>box(s).r+1).map(q=>q[0])},
      seen:[...document.querySelectorAll('#side,#side *')].filter(e=>shown(e)&&box(e).w>0&&box(e).r>0).length,inert:document.getElementById('side').inert,scrim:shown(document.getElementById('side-scrim')),
      off:off(),toggle:[t.x,t.y,t.w,t.h],toggleHit:tg.contains(document.elementFromPoint(t.x+t.w/2,t.y+t.h/2)),
      lights:ink(document.body).filter(q=>hit(q[1],{x:0,y:0,r:73,b:27})&&(()=>{const e=document.elementFromPoint(Math.min(72,Math.max(1,q[1].x+2)),Math.min(26,Math.max(1,q[1].y+2)));return e&&e.closest('#side,.pstrip');})()).map(q=>q[0]),
      bar:bar(s),row:row()};
  }
  // the ground every strip is part of: main::before
  function bar(s){
    const m=getComputedStyle(document.querySelector('main'),'::before'),q=s?getComputedStyle(s):{};
    return {y:parseFloat(m.top),w:parseFloat(m.width),h:parseFloat(m.height),ground:m.backgroundColor,line:m.boxShadow,strip:q.backgroundColor,stripLine:q.boxShadow,page:getComputedStyle(document.body).backgroundColor};
  }
  window.__side={measure,row,drags,box,off};
})()`;

const DOCKS = 1000;                                            // from here on it stands beside the page
async function show(b, page, open) {
  await b.ev("(setView('" + page + "'),hermesSide.open()===" + open + "||hermesSide.toggle(),1)");
  await b.move(30, 300);
  await sleep(420);                                             // the page's entrance, the slide
  const w = await b.ev("innerWidth");
  await b.move(Math.round(w / 2), 70); await sleep(40);         // the pointer comes up to the row
  await b.move(Math.round(w / 2), 30); await sleep(60);
}

async function atSize(b, w, h) {
  console.log("[" + w + "x" + h + "]");
  check("the app comes up", await b.goto(w, h));
  await b.ev(LIB);
  const got = [], up = w >= DOCKS ? "open" : "over";
  for (const page of PAGES) for (const open of [true, false]) {
    await show(b, page, open);
    const m = await b.ev("__side.measure()");
    m.at = page + (open ? " open" : " closed"); m.up = open;
    m.want = page + (open ? up : "closed");
    got.push(m);
  }
  const bad = (f) => { const o = {}; got.forEach((m) => { const v = f(m); if (v && (!Array.isArray(v) || v.length)) o[m.at] = v; }); return o; };
  const none = (name, f) => { const o = bad(f); check(name, !Object.keys(o).length, o); };
  none("(each page shows, with the sidebar as asked)", (m) => m.page + m.open !== m.want && [m.page, m.open]);
  none("nothing scrolls sideways", (m) => m.wide);
  none("open, the sidebar is the window's left edge, top to bottom, 240 wide", (m) => m.up && (m.side[0] !== 0 || m.side[1] !== 0 || m.side[3] !== h || m.side[2] !== 240 || m.inert) && m.side);
  none("closed, nothing of it is left: not a pixel, not a control", (m) => !m.up && (m.seen !== 0 || m.side[0] + m.side[2] > 0 || !m.inert) && [m.seen, m.side, m.inert]);
  none("a scrim only under one that lies over the page", (m) => m.scrim !== (m.up && up === "over") && [m.scrim]);
  const spots = {}; got.forEach((m) => { const k = JSON.stringify(m.toggle); (spots[k] = spots[k] || []).push(m.at); });
  check("its button is right of the window's own, in one place on every page, open and closed", Object.keys(spots).join() === "[80,12,28,28]", spots);
  none("the button, the title and all else in the row are on its middle", (m) => m.off);
  Object.keys(got[0].rows).forEach((k) => {
    const seen = {}; got.filter((m) => m.up).forEach((m) => { const s = JSON.stringify(m.rows[k]); (seen[s] = seen[s] || []).push(m.at); });
    check("#" + k + " keeps its place on every page, its icon at x=36",
      Object.keys(seen).length === 1 && got[0].rows[k][1] !== null && got[0].rows[k][1][0] === 36, seen);
  });
  none("the Settings icons sit at x=36 too", (m) => m.at === "mind open" && (!m.icons.length || m.icons.some((x) => x !== 36)) && [m.icons.length, m.icons.filter((x) => x !== 36).slice(0, 3)]);
  none("the bar goes from edge to edge on every page, with its own ground and a hairline on its lower edge", (m) =>
    (m.bar.w !== w || m.bar.h !== 52 || m.bar.y !== 0 || m.bar.ground === m.bar.page || m.bar.strip !== m.bar.ground || !/ -1px 0px 0px inset$/.test(m.bar.line) || m.bar.stripLine !== m.bar.line) && m.bar);
  none("every page's first row is the top 52px, right of a sidebar beside it and from the left without one", (m) =>
    !m.strip ? "no .pstrip" : (Math.abs(m.strip.box.y) > .5 || Math.abs(m.strip.box.h - 52) > .5 || (m.open === "open" ? m.strip.box.x < 240 : m.strip.box.x > 32)) && m.strip);
  none("the button lies on nothing in that row, and can be reached", (m) => (m.strip && m.strip.over.length ? m.strip.over : !m.toggleHit && ["covered"]));
  none("nothing in that row runs past its end", (m) => m.strip && m.strip.out);
  none("nothing to press under the window's buttons (x<73, y<27)", (m) => Object.keys(m.row.under));
  none("...and nothing to read there", (m) => m.lights);
  none("the band is the whole width, 52px tall", (m) => (m.row.band.w !== w || m.row.band.h !== 52) && m.row.band);
  none("everything that takes a press in the top row is outside the drag area", (m) => Object.keys(m.row.dead).length && m.row.dead);
  none("...and at least 80px of the row still moves the window", (m) => m.row.free < 80 && m.row.free);

  // the row names the place; full screen has no window buttons to stay clear of
  const names = {}, fs = {}, line = {};
  for (const page of PAGES) {
    await show(b, page, false);
    names[page] = await b.ev("(()=>{const t=[...document.querySelectorAll('.stage>:not([hidden]) .pstrip h2')].find(e=>e.getClientRects().length),r=t&&t.getBoundingClientRect(),c=t&&t.closest('.pstrip').getBoundingClientRect();return t?[t.textContent.trim(),Math.round(r.left),r.width>20&&r.right<=c.right,Math.round(document.querySelector('.stage>:not([hidden]) [data-slide]').getBoundingClientRect().left)]:null})()");
    await b.ev("(document.documentElement.dataset.fullscreen='1',1)"); await sleep(60);
    fs[page] = await b.ev("(()=>{const m=__side.measure(),t=m.strip;return [m.toggle.join(),t.over.length+m.off.length,m.toggleHit,Math.round([...document.querySelectorAll('.stage>:not([hidden]) .pstrip h2')].find(e=>e.getClientRects().length).getBoundingClientRect().left)]})()");
    await show(b, page, true);
    line[page] = await b.ev("(()=>{const m=e=>{const r=e.getBoundingClientRect();return Math.round((r.left+r.width/2)*10)/10;},on=q=>[...document.querySelectorAll(q)].filter(e=>e.getClientRects().length).map(m);return [on('#side-toggle svg'),on('#tab-hub svg'),on('#cs-convos .cs-item>svg:first-child'),document.getElementById('side-toggle').getBoundingClientRect().top]})()");
    await b.ev("(document.documentElement.dataset.fullscreen='0',1)");
  }
  check("in full screen, open: the button, the Hub and the conversations have their icons on one line, x=36", PAGES.every((p) => line[p][0].join() === "36" && line[p][1].join() === "36" && line[p][2].every((x) => x === 36) && line[p][3] === 12) && line.agent[2].length > 1, line);
  // right after the button, or over the page's column where that starts further in
  const after = (p, x, at) => x >= at + 32 && x <= at + (p === "mind" ? 10000 : 62);
  check("closed, the row says where you are, right after the button; the Hub's name is there for a screen reader alone", PAGES.every((p, i) => !!names[p] && names[p][0] === ["Hub", "New conversation", "Overview"][i] && (p === "hub" ? !names[p][2] : names[p][2] && after(p, names[p][1], 80))), names);
  check("in full screen the button takes the left edge, the row closes up to it, and both stay on their line", PAGES.every((p) => fs[p][0] === "10,12,28,28" && fs[p][1] === 0 && fs[p][2] && (p === "hub" || after(p, fs[p][3], 10) && fs[p][3] <= names[p][1])), [names, fs]);
  await show(b, "hub", false);
  check("...where it is read out as the page's heading", (await b.heard()).includes("heading:Hub"));
}

// Closed is out of reach of the keyboard and of a screen reader, not only of
// the eye; and it stays the owner's choice whatever leads to another page
async function gone(b) {
  console.log("[closed: keyboard, screen reader, links]");
  check("the app comes up", await b.goto(1440, 900));
  const tabs = async (n) => { const on = new Set(); for (let i = 0; i < n; i++) { await b.key("Tab"); on.add(await b.ev("(()=>{const a=document.activeElement;return a===document.body?'':(document.getElementById('side').contains(a)?'IN ':'')+(a.id||a.className)})()")); } return [...on]; };
  await b.ev("(hermesSide.open()||hermesSide.toggle(),document.activeElement.blur(),1)"); await sleep(350);
  const t1 = await tabs(8), h1 = await b.heard();
  check("(open: Tab goes through it, and it is read out)", t1.some((x) => x.startsWith("IN ")) && h1.includes("tab:Settings") && h1.includes("button:Hide sidebar"), [t1, h1.slice(0, 20)]);
  await b.ev("(hermesSide.toggle(),document.activeElement.blur(),1)"); await sleep(350);
  const t2 = await tabs(30), h2 = await b.heard();
  check("Tab never lands in it", t2.length > 3 && t2.includes("side-toggle") && !t2.some((x) => x.startsWith("IN ")), t2);
  check("...and nothing in it is read out but its button", h2.includes("button:Show sidebar") && !h2.some((x) => /^tab:(Hub|Agent|Settings)$/.test(x)), h2.slice(0, 20));
  const at = () => b.ev("[document.documentElement.dataset.page,document.documentElement.dataset.side].join()");
  const seen = [];
  await b.ev("(location.hash='#settings/system',1)"); await sleep(400); seen.push(await at());
  await b.ev("(openChat(),1)"); await sleep(400); seen.push(await at());
  await b.ev("(hermesHF.open(),1)"); await sleep(600); seen.push(await at());
  await b.ev("(setView('hub'),1)"); await sleep(400); seen.push(await at());
  check("a link, a way to the chat, a jump into Settings: another page, and it stays closed", seen.join(" ") === "mind,closed agent,closed mind,closed hub,closed", seen);
}

// one toggle, frame by frame
const FRAMES = `(async()=>{
  const R=document.documentElement,side=document.getElementById('side'),tg=document.getElementById('side-toggle'),col=[...document.querySelectorAll('.stage>:not([hidden]) [data-slide]')].find(e=>e.getClientRects().length);
  const lines=()=>{const r=document.createRange();r.selectNodeContents(col);return [col.clientWidth,Math.round(r.getBoundingClientRect().height)].join();};
  const frame=()=>new Promise(r=>requestAnimationFrame(r)),q=e=>Math.round(e.getBoundingClientRect().left*10)/10;
  const f=[],props=new Set(),names=new Set();const t0=performance.now();
  hermesSide.toggle();
  while(performance.now()-t0<460){
    for(const a of document.getAnimations()){if(!a.effect||!a.effect.target||a.playState!=='running')continue;const nm=a.animationName||a.transitionProperty||'script';
      if(!/^glide/.test(nm))continue;names.add(nm);for(const k of a.effect.getKeyframes())for(const p in k)if(!/^(offset|computedOffset|easing|composite)$/.test(p)&&p!=='visibility')props.add(p);}   // (a step, not a movement: seen until it is out)
    f.push([q(side),q(col),lines(),q(tg)]);await frame();}
  return {f,props:[...props].sort(),names:[...names].sort(),left:document.querySelectorAll('[data-gliding]').length,glide:[...document.querySelectorAll('[style*="--glide"]')].length,state:R.dataset.side};
})()`;
async function slide(b) {
  for (const [w, h] of [[1440, 900], [1180, 738], [900, 600]]) {
    console.log("[" + w + "x" + h + ", the slide]");
    check("the app comes up", await b.goto(w, h));
    for (const page of PAGES) {
      await show(b, page, false);
      for (const dir of ["opening", "closing"]) {
        const r = await b.ev(FRAMES), x = r.f.map((v) => v[0]), col = r.f.map((v) => v[1]), n = r.f.length, open = dir === "opening";
        const way = (a, up) => a.every((v, i) => !i || (up ? v >= a[i - 1] - .6 : v <= a[i - 1] + .6));
        const between = new Set(x.filter((v) => v < -2 && v > -238)).size;
        check(page + ", " + dir + ": the sidebar slides the whole way, one way", way(x, open) && x[n - 1] === (open ? 0 : -240) && between >= 3, [n, between, x[0], x[n - 1]]);
        check(page + ", " + dir + ": the page's column goes with it, or not at all under one that lies over it", w >= DOCKS ? way(col, open) && Math.abs(col[n - 1] - col[0]) > 20 : new Set(col).size === 1, [col[0], col[Math.floor(n / 2)], col[n - 1]]);
        check(page + ", " + dir + ": no line wraps on the way", new Set(r.f.map((v) => v[2])).size === 1, [...new Set(r.f.map((v) => v[2]))]);
        check(page + ", " + dir + ": the button stays put", new Set(r.f.map((v) => v[3])).size === 1);
        check(page + ", " + dir + ": transform and opacity alone, and nothing left behind", r.names.length > 0 && r.props.every((p) => p === "transform" || p === "opacity") && r.left === 0 && r.glide === 0, [r.names, r.props, r.left, r.glide]);
      }
    }
  }
  console.log("[reduced motion]");
  await b.still(true); check("the app comes up", await b.goto(1440, 900));
  await show(b, "hub", false);
  const r = await b.ev(FRAMES);
  check("at once, with nothing animated", r.state === "open" && r.names.length === 0 && r.f.every((v) => v[0] === 0) && r.left === 0, [r.names, r.f.slice(0, 3)]);
  // what comes up at once takes the focus at once
  await b.size(900, 600); await sleep(200);
  for (const page of PAGES) {
    await show(b, page, false); await b.ev("(document.activeElement.blur(),hermesSide.toggle(),1)"); await sleep(120);
    const f = await b.ev("[document.documentElement.dataset.side,document.activeElement.id].join()");
    check(page + ": over the page, the focus is in it", f === "over," + { hub: "tab-hub", agent: "tab-agent", mind: "tab-mind" }[page], f);
  }
  await b.ev("(hermesSide.away(),document.activeElement.blur(),1)"); await sleep(120); await b.key("/"); await sleep(120);
  check("Settings, \"/\": the search that comes up has the focus", (await b.ev("document.activeElement.id")) === "set-search", await b.ev("document.activeElement.id"));
  await b.still(false);
}

// A narrow window: over the page, until something in it is chosen or not
async function over(b) {
  for (const [w, h] of [[900, 600], [738, 492]]) {
    console.log("[" + w + "x" + h + ", over the page]");
    await b.goto(w, h); await b.ev("(localStorage.clear(),1)");
    check("the app comes up", await b.goto(w, h));
    await b.ev(LIB);
    const st = () => b.ev("[document.documentElement.dataset.page,document.documentElement.dataset.side,(document.activeElement||{}).id||(document.activeElement||{}).className||''].join()");
    const click = async (sel) => { const p = await b.ev("(()=>{const r=document.querySelector(" + JSON.stringify(sel) + ").getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()"); await b.press(p[0], p[1]); await sleep(380); };
    check("it starts closed", (await st()).startsWith("hub,closed"), await st());
    const col = () => b.ev("JSON.stringify(document.getElementById('wgrid').getBoundingClientRect())");
    const was = await col();
    await click("#side-toggle");
    const o = await b.ev("(()=>{const at=(x,y)=>document.elementFromPoint(x,y),s=document.getElementById('side-scrim'),c=getComputedStyle(s);return {side:document.documentElement.dataset.side,scrim:s.contains(at(innerWidth-20,300))&&s.contains(at(300,20)),solid:getComputedStyle(document.getElementById('side')).backgroundColor,op:+c.opacity,blur:c.backdropFilter,deck:document.querySelector('.deck').inert}})()");
    check("its button brings it up over the page, which keeps its place", o.side === "over" && (await col()) === was, o);
    const ring = () => b.ev("[document.activeElement.id,document.activeElement.matches(':focus-visible')].join()");
    const r1 = await ring(); await click("#side-toggle"); const r2 = await ring(); await click("#side-toggle");
    check("...the focus is in it, then on its button again, and a press draws no focus ring", r1 === "tab-hub,false" && r2 === "side-toggle,false", [r1, r2]);
    check("...a light scrim over all the rest of the window, no blur", o.scrim && o.op > 0 && o.op < 1 && (!o.blur || o.blur === "none"), o);
    check("...the page under it takes neither keys nor presses, and nothing shows through the sidebar", o.deck === true && !/rgba|transparent/.test(o.solid), o);
    const ins = []; for (let i = 0; i < 12; i++) { await b.key("Tab"); ins.push(await b.ev("!document.querySelector('.deck').contains(document.activeElement)")); }
    check("...Tab does not go under the scrim", ins.every(Boolean), ins);
    const round = async (back) => { const o = []; for (let i = 0; i < 12; i++) { await b.key("Tab", back); o.push(await b.ev("document.getElementById('side').contains(document.activeElement)?'in':document.activeElement.id||'nowhere'")); } return o; };
    const r3 = await round(false), r4 = await round(true);
    check("...it goes round the sidebar and its button, both ways", [r3, r4].every((r) => r.includes("in") && r.includes("side-toggle") && r.every((x) => x === "in" || x === "side-toggle")), [r3, r4]);
    // a press on its empty part takes the focus; closing it still ends somewhere
    await b.press(200, 20); await b.key("Escape"); await sleep(380);
    const r5 = await ring(); await click("#side-toggle");
    check("...pressed where it is empty, then Esc: the focus is on its button", r5 === "side-toggle,true", r5);
    // the shell hears of a press in the top row first: this one must reach the page
    await b.move(500, 60); await sleep(40); await b.move(500, 20); await sleep(60);
    const dead = await b.ev("__side.drags(500,20)"); await b.press(500, 20); await sleep(380);
    check("a press outside closes it, in the top row too", !dead && (await st()).startsWith("hub,closed"), [dead, await st()]);
    await click("#side-toggle"); await b.press(w - 40, 300); await sleep(380);
    check("...and does nothing to what lies there", (await st()).startsWith("hub,closed") && await b.ev("document.getElementById('wpop').hidden"), await st());
    await b.ev("(document.getElementById('side-toggle').focus(),1)"); await b.key("Enter"); await sleep(380); await b.key("Tab");
    const inn = await b.ev("document.getElementById('side').contains(document.activeElement)"); await b.key("Escape"); await sleep(380);
    check("by keyboard: Enter opens it, Tab goes in, Esc closes it, and the focus is on its button", inn && (await st()) === "hub,closed,side-toggle", [inn, await st()]);
    // twice on the Hub's row: under it is a part of a card with no words (a press on words selects one)
    await b.ev("(()=>{const t=document.querySelector('#wgrid .w').appendChild(document.createElement('i'));t.id='bare';t.style.cssText='position:fixed;left:20px;top:58px;width:160px;height:28px;z-index:3';return 1})()");
    await click("#side-toggle"); await b.press(60, 72); await sleep(120); const over2 = await b.ev("!!document.elementFromPoint(60,72).closest('#bare')"); await b.press(60, 72, 2); await sleep(420);
    const pop = () => b.ev("!document.getElementById('wpop').hidden"), dbl = [over2, await st(), await pop()];
    await sleep(400); await b.press(60, 72); await sleep(420); dbl.push(await pop()); await b.key("Escape"); await sleep(420);
    check("a double click on one of its rows opens nothing on the page behind it", dbl[0] && dbl[1].startsWith("hub,closed") && !dbl[2] && dbl[3], dbl);
    // Pin is pressed: the list is drawn again without the button that had the focus
    await b.ev("(setView('agent'),1)"); await sleep(500); await b.ev("(hermesSide.open()||hermesSide.toggle(),1)"); await sleep(380);
    const pin = await b.ev("(()=>{const r=document.querySelectorAll('#cs-convos .cs-item')[1].querySelector('.cs-pin').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()");
    await b.move(pin[0] - 60, pin[1]); await sleep(120); await b.press(pin[0], pin[1]); await sleep(500);
    const p1 = await b.ev("[document.documentElement.dataset.side,document.activeElement.id,document.activeElement.matches(':focus-visible')].join()"); await b.key("Tab");
    const p2 = await b.ev("document.getElementById('side').contains(document.activeElement)"); await b.key("Escape"); await sleep(380);
    check("Pin pressed with the mouse: the focus is on the sidebar's button, without a ring, Tab goes on in the sidebar and Esc closes it", p1 === "over,side-toggle,false" && p2 && (await st()).endsWith("closed,side-toggle"), [p1, p2, await st()]);
    await b.ev("(document.getElementById('bare')?.remove(),1)");
    await click("#side-toggle"); await click("#tab-mind");
    check("a page is a choice: there, and the sidebar is gone", (await st()).startsWith("mind,closed"), await st());
    await click(".set-panel:not([hidden]) .set-list");
    check("the section's name brings the list up", (await st()).startsWith("mind,over") && await b.ev("document.activeElement===document.querySelector('.set-item.on')"), await st());
    await click('.set-item[data-sec="sec-models"]');
    check("...no ring there either: the focus waits on the button", (await ring()) === "side-toggle,false", await ring());
    check("...a section is a choice too", (await st()).startsWith("mind,closed") && await b.ev("!document.getElementById('sec-models').hidden"), await st());
    await click("#side-toggle"); await click("#tab-agent");
    await click("#side-toggle"); await click("#cs-convos .cs-item:not(.on)");
    check("...and a conversation: open, named in the row, the sidebar gone", (await st()).startsWith("agent,closed") && (await b.ev("document.getElementById('ag-title').textContent")).startsWith("Weather this weekend"), await b.ev("document.getElementById('ag-title').textContent"));
    check("...clicked, it leaves the keyboard in the message box", (await st()).endsWith(",input"), await st());
    const during = await b.ev("(async()=>{const n=()=>document.querySelectorAll('#cs-convos .cs-item[data-sid]').length,was=n();cvTerm='lease';await renderChatSide();const o=[was,n()];cvTerm='';return o})()");
    check("the list stands while a search is on: its results are in the page", during[0] > 0 && during[0] === during[1], during);
    // one Esc, one layer: the model menu, then the sidebar, then the Agent page's own panel
    await b.ev("(document.getElementById('ag-railbtn').click(),1)"); await sleep(300);
    await click("#side-toggle"); await click("#p-model"); await sleep(200);
    const lay = () => b.ev("[!document.getElementById('model-menu').hidden,document.documentElement.dataset.side==='over',document.getElementById('agent-rail').classList.contains('open')].map(Number).join('')");
    const esc = [await lay()]; for (let i = 0; i < 3; i++) { await b.key("Escape"); await sleep(380); esc.push(await lay()); }
    check("Esc: the model menu, the sidebar, the activity panel, one at a time", esc.join() === "111,011,001,000", esc);
  }
}

// The window changes size with it open, closed, over the page
async function resize(b) {
  console.log("[the window changes size]");
  await b.goto(1440, 900); await b.ev("(localStorage.clear(),1)"); await b.goto(1440, 900); await b.ev(LIB);
  const at = async (w) => { await b.size(w, 700); await sleep(120); const m = await b.ev("(()=>{const m=__side.measure();return [m.open,m.wide.length,m.toggle[0],m.strip.over.length]})()"); return m.join(); };
  const walk = async (ws) => { const o = []; for (const w of ws) o.push(w + ":" + await at(w)); return o.join(" "); };
  const a = await walk([1440, 1100, 1099, 1000, 999, 738, 999, 1000, 1100]);
  check("nobody chose: there from 1100px on, gone below", a === "1440:open,0,80,0 1100:open,0,80,0 1099:closed,0,80,0 1000:closed,0,80,0 999:closed,0,80,0 738:closed,0,80,0 999:closed,0,80,0 1000:closed,0,80,0 1100:open,0,80,0", a);
  await b.size(1440, 700); await sleep(150); await b.ev("(hermesSide.toggle(),hermesSide.toggle(),1)"); await sleep(400);
  const c = await walk([1440, 1000, 999, 738, 1000, 1440]);
  check("chosen open: beside the page wherever there is room, never over it by itself", c === "1440:open,0,80,0 1000:open,0,80,0 999:closed,0,80,0 738:closed,0,80,0 1000:open,0,80,0 1440:open,0,80,0", c);
  await b.size(900, 700); await sleep(150); await b.ev("(hermesSide.toggle(),1)"); await sleep(400);
  const d = await walk([900, 760, 1000, 900]);
  check("up over the page while the window grows: beside it, and gone again when it shrinks", d === "900:over,0,80,0 760:over,0,80,0 1000:open,0,80,0 900:closed,0,80,0", d);
  await b.size(1440, 700); await sleep(120); await b.ev("(hermesSide.toggle(),1)"); await sleep(400);
  const e = await walk([1440, 900, 1440]);
  check("chosen closed: closed at every width", e === "1440:closed,0,80,0 900:closed,0,80,0 1440:closed,0,80,0", e);
}

async function overlays(b, w, h) {
  console.log("[" + w + "x" + h + ", with something open over the page]");
  check("the app comes up", await b.goto(w, h)); await b.ev(LIB);
  await show(b, "hub", false);
  // (1) a pop-out: its sheet can reach the top row in a small window
  await b.ev("(openPop('system'),1)");
  await b.until("!document.getElementById('wpop').hidden", 3000); await sleep(500);
  await b.move(Math.round(w / 2), 70); await sleep(40); await b.move(Math.round(w / 2), 30); await sleep(60);
  // tall enough to be there whatever the fixture holds
  await b.ev("(document.getElementById('wpop-sheet').style.cssText='margin-top:0;align-self:flex-start;min-height:300px',1)");
  await b.move(Math.round(w / 2) + 5, 28); await sleep(80);
  const p = await b.ev("(()=>{const s=document.getElementById('wpop-sheet').getBoundingClientRect(),r=__side.row();let d=0;for(let x=Math.ceil(s.left);x<s.right;x+=5)for(let y=Math.max(0,Math.ceil(s.top));y<Math.min(52,s.bottom);y+=5)if(__side.drags(x,y))d++;return {top:s.top,d,dead:r.dead}})()");
  check("a pop-out in the top row: no press on it moves the window", p.top < 52 && p.d === 0 && !Object.keys(p.dead).length, p);
  await b.ev("(document.getElementById('wpop-sheet').style.cssText='',closePop(),1)");
  await b.until("document.getElementById('wpop').hidden", 3000); await sleep(120);
  const q = await b.ev("__side.row()");
  check("...closed again, without the pointer moving: the row is as it was", !Object.keys(q.dead).length && q.free >= 80, q);
  // (2) the model menu opens upwards from the sidebar's foot
  for (const by of ["its row in the sidebar", "something else, the sidebar closed"]) {
    await show(b, "hub", by[0] === "i");
    const c = await b.ev("(()=>{const r=__side.box(document.getElementById('p-model'));return [r.x+r.w/2,r.y+r.h/2]})()");
    if (by[0] === "i") await b.press(c[0], c[1]); else await b.ev("(document.getElementById('model-pill').click(),1)");
    await b.until("!document.getElementById('model-menu').hidden", 3000); await sleep(400);
    await b.move(100, 60); await sleep(40); await b.move(100, 30); await sleep(60);
    const m = await b.ev("(()=>{const x=document.getElementById('model-menu'),q=__side.box(x),r=__side.row();return {shown:!x.hidden,side:document.documentElement.dataset.side,box:[q.x,q.y,q.r,q.b],in:q.x>=0&&q.y>=0&&q.r<=innerWidth&&q.b<=innerHeight,dead:r.dead,free:r.free}})()");
    check("the model menu, opened by " + by + ": with the sidebar it belongs to, inside the window, and the next press closes it, in the top row too", m.shown && m.side === "over" && m.in && !Object.keys(m.dead).length && m.free === 0, m);
    await b.press(Math.round(w / 2), 6); await sleep(800);      // its exit, and a double click's time
    const n = await b.ev("({shown:!document.getElementById('model-menu').hidden,side:document.documentElement.dataset.side,free:__side.row().free})");
    check("...it is closed, the sidebar with it, and the row moves the window again", !n.shown && n.side === "closed" && n.free >= 80, n);
  }
  // ...and a pop-out that comes up while the sidebar lies over the page is over both
  await show(b, "hub", true);
  await b.ev("(openPop('system'),1)"); await sleep(700);
  const lay = () => b.ev("[!document.getElementById('wpop').hidden,document.documentElement.dataset.side].join()");
  const esc = [await lay(), await b.ev("[!!document.elementFromPoint(innerWidth/2,60).closest('#wpop'),!document.elementFromPoint(94,26).closest('#side,#side-toggle'),document.getElementById('wpop').contains(document.activeElement)].join()")];
  for (let i = 0; i < 2; i++) { await b.key("Escape"); await sleep(450); esc.push(await lay()); }
  check("a pop-out over an open sidebar: it covers it, has the focus, and Esc takes one at a time", esc.join(" ") === "true,over true,true,true false,over false,closed", esc);
  // (3) Customize puts other controls in the Hub's row
  await show(b, "hub", false);
  await b.ev("(document.getElementById('edit-toggle').click(),1)"); await sleep(500);
  const e = await b.ev("(()=>{const r=__side.row();return {on:document.getElementById('view-hub').classList.contains('editing')||!!document.querySelector('.wgrid.editing'),dead:r.dead,free:r.free,over:__side.measure().strip.over,off:__side.off()}})()");
  check("Customize: the row's controls are its own, right after the click that opened it, and on its line", e.on && !Object.keys(e.dead).length && !e.over.length && !e.off.length && e.free >= 80, e);
  await b.ev("(document.getElementById('edit-toggle').click(),1)"); await sleep(300);
  // (4) the first-run sheet fills the window
  await b.ev("(hermesOnboarding.open(),1)");
  await sleep(1200); await b.move(Math.round(w / 2), 26); await sleep(80);
  const s = await b.ev("(()=>{const r=__side.row();return {dead:r.dead,free:r.free,over:!!document.elementFromPoint(innerWidth/2,20).closest('[role=dialog]')}})()");
  check("a sheet that fills the window: its controls in the top row are its own, and the rest moves the window", s.over && !Object.keys(s.dead).length && s.free >= 80, s);
}

// The sidebar changes the page's width, so every line above the reader wraps
// anew. Measured with the browser's own scroll anchoring off, as in WebKit.
async function place(b, w, h) {
  console.log("[" + w + "x" + h + ", what is being read while the sidebar opens and closes]");
  check("the app comes up", await b.goto(w, h));
  await b.ev("(document.head.appendChild(Object.assign(document.createElement('style'),{textContent:'*{overflow-anchor:none!important}'})),1)");
  await b.ev("(setView('agent'),hermesSide.open()||hermesSide.toggle(),1)"); await sleep(500);
  const words = "The movers can come on either morning, and the lease says the keys are due by noon on the last day of the month. ";
  await b.ev("(()=>{const m=document.getElementById('msgs');m.innerHTML='';for(let i=0;i<24;i++){const d=document.createElement('div');d.className='bubble bot';d.textContent=i+'. '+" + JSON.stringify(words) + ".repeat(2+i%3);m.appendChild(d);}" +
    "m.scrollTop=m.scrollHeight})()"); await sleep(200);
  const toggle = async () => { const a = await b.ev("document.getElementById('msgs').clientWidth"); await b.ev("(hermesSide.toggle(),1)"); await sleep(400); return a !== await b.ev("document.getElementById('msgs').clientWidth"); };
  const gap = () => b.ev("(()=>{const m=document.getElementById('msgs');return Math.round(m.scrollHeight-m.scrollTop-m.clientHeight)})()");
  const at = [];
  for (let i = 0; i < 4; i++) at.push([await toggle(), await gap()]);
  check("at the end of a conversation: still at the end, each time", at.every((x) => x[0] && x[1] <= 2), at);
  // an approval card whose buttons are in view, with the reply still above it
  await b.ev("(()=>{const m=document.getElementById('msgs'),a=document.createElement('div');a.className='approval';a.innerHTML='<div style=\"height:120px\">rm -rf ~/Desktop/old-notes</div><div class=\"row\"><button>Approve</button></div>';m.appendChild(a);const d=document.createElement('div');d.style.height='90px';m.appendChild(d);" +
    "m.scrollTop+=a.querySelector('.row').getBoundingClientRect().bottom-m.getBoundingClientRect().bottom+8})()"); await sleep(200);
  const seen = () => b.ev("(()=>{const m=document.getElementById('msgs').getBoundingClientRect(),r=document.querySelector('#msgs .approval .row button').getBoundingClientRect();return r.top>=m.top-.5&&r.bottom<=m.bottom+.5})()");
  const ap = [await seen()];
  for (let i = 0; i < 4; i++) { await toggle(); ap.push(await seen()); }
  check("an approval whose buttons were in view keeps them in view", ap.every(Boolean), ap);
  // in the middle: the line at the top edge stays there
  for (const [what, page, sel] of [["a conversation", "agent", "#msgs"], ["Settings", "mind", "#view-mind"]]) {
    await b.ev("(setView('" + page + "'),1)"); await sleep(500);
    if (page === "mind") await b.ev("(()=>{const s=document.querySelector('#set-panels .set-panel:not([hidden]) .set-body');for(let i=0;i<20;i++){const p=document.createElement('p');p.textContent=i+'. '+" + JSON.stringify(words) + ".repeat(3);s.appendChild(p);}})()");
    await b.ev("(()=>{const m=document.querySelector('" + sel + "');m.scrollTop=Math.round(m.scrollHeight*.45)})()"); await sleep(250);
    await b.ev("(()=>{const r=document.querySelector('" + sel + "').getBoundingClientRect();window.__line=document.elementFromPoint(r.left+r.width/2,r.top+100);window.__h=()=>{const q=__line.getBoundingClientRect();return [Math.round(q.top-r.top),Math.round(q.bottom-r.top)]}})()");
    const y = [await b.ev("__h()")];
    for (let i = 0; i < 4; i++) { await toggle(); y.push(await b.ev("__h()")); }
    check("in the middle of " + what + ": the paragraph at the top edge stays there", y[0][1] - y[0][0] < 400 && y.every((v) => v[0] < 140 && v[1] > 52), y);
  }
  // the Hub lays its cards out in other columns at the other width
  await b.ev("(setView('hub'),document.querySelectorAll('#wgrid .w-body').forEach((e,i)=>{e.innerHTML='';for(let k=0;k<5+i%3;k++){const p=document.createElement('p');p.textContent=k+'. '+" + JSON.stringify(words) + ".repeat(1+(i+k)%3);e.appendChild(p);}}),1)"); await sleep(500);
  const hub = await b.ev(`(async()=>{
    const v=document.getElementById('view-hub'),nap=ms=>new Promise(r=>setTimeout(r,ms));
    const lines=()=>{const o=[],w=document.createTreeWalker(document.getElementById('wgrid'),NodeFilter.SHOW_TEXT);while(w.nextNode()){if(!w.currentNode.data.trim())continue;const g=document.createRange();g.selectNodeContents(w.currentNode);const q=g.getBoundingClientRect();if(q.width>2&&q.bottom>52&&q.top<innerHeight)o.push([g,q.top]);}return o;};
    const max=v.scrollHeight-v.clientHeight,back=[],jump=[];let n=0,turned=0;
    for(let y=20;y<max-20;y+=45){v.scrollTop=y;await nap(50);const at=lines(),s0=v.scrollTop,w0=v.clientWidth;if(!at.length)continue;
      hermesSide.toggle();await nap(90);if(v.clientWidth!==w0)turned++;
      const seen=at.map(l=>[l[0].getBoundingClientRect(),l[1]]).filter(q=>q[0].height).map(q=>Math.abs(q[0].top-q[1]));
      if(v.scrollTop>0&&v.scrollTop<v.scrollHeight-v.clientHeight-1&&seen.length&&Math.min(...seen)>64)jump.push([y,Math.round(Math.min(...seen))]);
      hermesSide.toggle();await nap(90);n++;if(Math.abs(v.scrollTop-s0)>1)back.push([y,Math.round(v.scrollTop-s0)]);}
    return {max,n,turned,back,jump};})()`);
  check("(a Hub to step through)", hub.n > 5 && hub.turned === hub.n, hub);
  check("anywhere on the Hub: what was at the top edge is still there, and exactly where it was once the sidebar is back", !hub.jump.length && !hub.back.length, hub);
}

// ...and on the real pages of Settings, where a line is a cell of a table, a
// chip that joins the row above or a name that is hidden at the other width
// a turn under way: the page's own streamJob, its polls answered here
async function turn(b, w, h) {
  check("the app comes up", await b.goto(w, h));
  const say = (n) => "Here is what I found so far. " + "The movers can come on either morning, and the keys are due by noon. ".repeat(n);
  await b.ev("(()=>{const f=window.fetch;window.__poll={};window.fetch=(u,o)=>/\\/api\\/chat\\/poll/.test(u)?Promise.resolve({ok:true,status:200,json:async()=>Object.assign({state:'running',text:'',status:'',approval:null,done:false,reply:'',persisted:true,deep:null},window.__poll)}):f(u,o);" +
    "setView('agent');if(hermesSide.open())hermesSide.toggle();const m=document.getElementById('msgs');m.innerHTML='';for(let i=0;i<12;i++)addBubble(" + JSON.stringify(say(4)) + ",i%2?'bot':'user',false);" +
    "window.__gap=()=>Math.round(m.scrollHeight-m.scrollTop-m.clientHeight);window.__btn=()=>{const q=m.getBoundingClientRect(),r=document.querySelector('#msgs .approval .row button').getBoundingClientRect();return [Math.round(r.top),r.top>=q.top-.5&&r.bottom<=q.bottom+.5]}})()"); await sleep(500);
  const poll = async (p) => { await b.ev("(window.__poll=" + JSON.stringify(p) + ",1)"); await sleep(1100); };
  await b.ev("(streamJob('J1',addBubble('','bot',false),session),1)");
  await poll({ text: say(1) });
  await b.ev("(()=>{const t=document.createTreeWalker([...document.querySelectorAll('#msgs .bubble .md')].pop(),NodeFilter.SHOW_TEXT).nextNode();getSelection().setBaseAndExtent(t,8,t,20)})()");
  const sel = await b.ev("String(getSelection())"); await poll({ text: say(3) });
  check("words selected in a reply stay selected as it grows", sel.length === 12 && await b.ev("String(getSelection())") === sel, [sel, await b.ev("String(getSelection())")]);
  const kept = await b.ev("(()=>{const d=document.body.appendChild(document.createElement('div')),s=getSelection(),draw=()=>{d.innerHTML=renderMd('First one.\\n\\nSecond one.\\n\\nThird.')},at=i=>d.querySelectorAll('p')[i].firstChild,out=[];draw();" +
    "for(const f of [()=>s.setBaseAndExtent(at(1),0,at(1),6),()=>s.setBaseAndExtent(at(1),6,at(1),0),()=>s.setBaseAndExtent(at(1),0,at(2),0),()=>s.setBaseAndExtent(at(0),2,at(1),11)]){f();const was=String(s),keep=keepSel(d);draw();keep();out.push([was,String(s)])}d.remove();return out})()");
  check("...from the first word of a paragraph too, picked either way, and a whole paragraph", kept.every((p) => p[0] && p[0] === p[1]), kept);
  check("...and who is at its end follows it", await b.ev("__gap()") <= 2, await b.ev("__gap()"));
  await b.ev("(document.getElementById('msgs').scrollTop-=40,1)"); await poll({ text: say(6) });
  const up = await b.ev("__gap()"); await poll({ text: say(9) });
  check("one small step up, and it is not pulled back down", up >= 40 && await b.ev("__gap()") > up, [up, await b.ev("__gap()")]);
  await b.ev("(()=>{const m=document.getElementById('msgs');m.scrollTop=m.scrollHeight})()"); await sleep(100);
  // cards of the tools it used, then the question
  await b.ev("(()=>{for(let i=0;i<3;i++){const d=document.createElement('div');d.className='showin-group';d.style.height='160px';document.getElementById('msgs').appendChild(d);}" +
    "new MutationObserver((l,o)=>{const a=document.querySelector('#msgs .approval');if(a){o.disconnect();requestAnimationFrame(()=>{window.__first=[getComputedStyle(a).opacity,getComputedStyle(a).transform]});}}).observe(document.getElementById('msgs'),{childList:true,subtree:true})})()");
  await poll({ text: say(9), state: "approval", approval: { approval_id: "a1", command: "rm -rf ~/Desktop/old-notes", description: "recursive delete" } });
  const at = await b.ev("__btn()");
  check("an approval comes after everything the turn has drawn, its buttons in view", at[1] && await b.ev("(()=>{const a=document.querySelector('#msgs .approval');return [...document.querySelectorAll('#msgs>*')].every(n=>n.contains(a)||n.getBoundingClientRect().bottom<=a.getBoundingClientRect().top+.5)})()"), at);
  check("...whole in its first frame: what can be pressed can be read", String(await b.ev("window.__first")) === "1,none", await b.ev("window.__first"));
  await b.ev("(hermesDeep('J1',[...document.querySelectorAll('#msgs .bubble.bot')].pop(),{state:'done',ok:true,model:'opus',text:" + JSON.stringify(say(40)) + "}),1)"); await sleep(300);
  check("...and Claude's answer, however long, does not move them", String(await b.ev("__btn()")) === String(at), [at, await b.ev("__btn()")]);
  await poll({ state: "done", done: true, ok: true, text: say(9), reply: say(9) });
  // a box shown for the first time has its width's rules before it is painted
  const drawn = await b.ev("(async()=>{const s=document.head.appendChild(document.createElement('style')),d=document.body.appendChild(document.createElement('div'));d.id='roomy';s.textContent='#roomy{position:fixed;top:0;left:0;width:400px;height:20px}#roomy[data-room~=\"520\"]{height:60px}';" +
    "d.hidden=true;hermesRoom(d,[520]);const f=()=>new Promise(r=>requestAnimationFrame(()=>r(d.offsetHeight)));await f();await f();d.hidden=false;await f();const h=await f();d.remove();s.remove();return h})()");
  check("a box shown for the first time gets its width's rules", drawn === 60, drawn);
  check("...which is no error on the page, though they change its height", await b.ev("window.__loop") === 0, await b.ev("window.__loop"));
}

async function settings(b) {
  const was = {}; Object.keys(SET).forEach((k) => { was[k] = API[k]; }); Object.assign(API, SET);
  const go = async (sec) => { await b.ev("(setView('mind'),settingsShow('" + sec + "'),1)"); await sleep(900); };
  console.log("[Settings, the list of sections]");
  check("the app comes up", await b.goto(1440, 900));
  await go("overview");
  const fit = [];
  for (const h of [1009, 1008, 929, 928, 900, 897, 896, 777, 776, 738]) {
    await b.size(1440, h); await sleep(200);
    const m = await b.ev("(()=>{const n=document.getElementById('set-nav'),q=n.getBoundingClientRect(),r=[...n.querySelectorAll('.set-item')];return [r.length,r.filter(e=>{const c=e.getBoundingClientRect();return c.top>=q.top-.5&&c.bottom<=q.bottom+.5}).length]})()");
    if (m[0] !== 14 || m[1] !== 14) fit.push([h, m]);
  }
  check("all 14 sections show without scrolling, down to a window 738 high", fit.length === 0, fit);
  for (const [w, h] of [[1100, 700], [1000, 600]]) {
    console.log("[" + w + "x" + h + ", Settings \u203a Models, step by step]");
    check("the app comes up", await b.goto(w, h));
    await b.ev(LIB);
    const lines = () => b.ev("(()=>{setView('mind');const o={n:0,off:{}};document.querySelectorAll('.set-panel').forEach(p=>{settingsShow(p.id);const x=__side.off();o.n++;if(x.length)o.off[p.id]=x});return o})()");
    const l1 = await lines(); await b.ev("(hermesSide.toggle(),1)"); await sleep(400); const l2 = await lines(); await b.ev("(hermesSide.toggle(),1)"); await sleep(400);
    check("every section's title row is on the strip's line, with the sidebar and without", l1.n === 14 && !Object.keys(l1.off).length && !Object.keys(l2.off).length, [l1, l2]);
    await b.ev("(document.head.appendChild(Object.assign(document.createElement('style'),{textContent:'*{overflow-anchor:none!important}'})),1)");
    await go("models");
    await b.ev("(document.querySelector('[data-adv-act=more]').click(),document.querySelector('#mind-extra-promptbudget .set-chev').click(),hermesSide.open()||hermesSide.toggle(),1)"); await sleep(600);
    const got = await b.ev(`(async()=>{
      const v=document.getElementById('view-mind'),body=document.querySelector('#sec-models .set-body'),nap=ms=>new Promise(r=>setTimeout(r,ms));
      const lines=()=>{const o=[],w=document.createTreeWalker(body,NodeFilter.SHOW_TEXT);while(w.nextNode()){const e=w.currentNode.parentElement;if(!w.currentNode.data.trim())continue;const q=e.getBoundingClientRect();if(q.width>2&&q.height>2&&q.bottom>62&&q.top>56&&q.top<180)o.push([e,q.top]);}return o.sort((a,b)=>a[1]-b[1]).slice(0,4);};
      const max=v.scrollHeight-v.clientHeight,back=[],jump=[],rows=document.querySelectorAll('#sec-models .adv-tr').length;let n=0,turned=0;
      for(let y=16;y<max-40;y+=24){v.scrollTop=y;await nap(30);const at=lines(),s0=v.scrollTop;if(!at.length)continue;
        const w0=v.clientWidth;hermesSide.toggle();await nap(50);if(v.clientWidth!==w0)turned++;
        const seen=at.map(l=>[l[0].getBoundingClientRect(),l[1]]).filter(q=>q[0].height).map(q=>Math.abs(q[0].top-q[1]));
        if(v.scrollTop<v.scrollHeight-v.clientHeight-1&&seen.length&&Math.min(...seen)>64)jump.push([y,Math.round(Math.min(...seen)),at[0][0].textContent.trim().slice(0,24)]);
        hermesSide.toggle();await nap(50);n++;
        if(Math.abs(v.scrollTop-s0)>1)back.push([y,Math.round(v.scrollTop-s0),at[0][0].textContent.trim().slice(0,24)]);}
      return {rows,max,n,turned,back,jump};})()`);
    check("(a page to step through: the table, both folds)", got.rows === 6 && got.n > 20 && got.turned === got.n, got);
    check("closed and opened again, it is exactly where it was, at every step", got.back.length === 0, [got.back.length, got.back.slice(0, 6)]);
    check("...and closed, what was at the top edge is still there", got.jump.length === 0, got.jump);
  }

  // the minute's read brings a new change in, above what is being read or pointed at
  console.log("[1180x738, Settings \u203a GitHub, while it is being read]");
  const chg = (i) => ({ id: "ghc-00000000000" + i, repo: "me/site", branch: "hermes/b" + i, state: "pending", title: "Change " + i, requested_at: 1798000000 + i, pr: {} });
  API["/api/github/status"] = { ok: true, connected: true, login: "me", expires_at: 1899000000, expires_in_days: 900, writes_paused: false, paused: { holds: [] }, attention: [], drift: [], pending: 1, pending_ids: [chg(1).id],
    repos: ["a", "b", "c", "d", "e", "f"].map((n) => ({ full_name: "me/" + n, private: true, default_branch: "main", enabled: false, protection: { state: "protected" } })), check: { last: 1798000000, ok: true } };
  API["/api/github/changes"] = { ok: true, pending: 1, changes: [chg(1)] };
  check("the app comes up", await b.goto(1180, 738)); await go("github");
  const more1 = async (n) => { const l = []; for (let i = n; i; i--) l.push(chg(i)); API["/api/github/changes"] = { ok: true, pending: n, changes: l }; Object.assign(API["/api/github/status"], { pending: n, pending_ids: l.map((c) => c.id) });
    await b.ev("(hermesGitHub.poll(true),1)"); await sleep(500); };
  const row = () => b.ev("(()=>{const r=document.querySelector('#mind-extra-github .gh-row[data-repo=\"me/e\"] [data-gh=repo-on]').getBoundingClientRect();return [Math.round(r.top),r.left+20,r.top+10,document.querySelectorAll('#mind-extra-github [data-gh=review]').length]})()");
  await b.move(300, 20); await b.ev("(document.getElementById('view-mind').scrollTop=9999,1)"); await sleep(200);
  const r0 = await row(); await more1(2); const r1 = await row();
  check("what is being read stays where it is when a change comes in above it", r0[3] === 1 && r1[3] === 2 && Math.abs(r1[0] - r0[0]) <= 1, [r0, r1]);
  await b.ev("(document.getElementById('view-mind').scrollTop=0,1)"); await sleep(200);
  const p0 = await row(); await b.move(p0[1], p0[2]); await sleep(100); await more1(3); const p1 = await row();
  check("...and at the top of the page so does the button under the pointer", p1[3] === 3 && Math.abs(p1[0] - p0[0]) <= 1, [p0, p1]);
  // an alert's button names its repository too: it is not the row
  Object.assign(API["/api/github/status"], { drift: [{ repo: "me/e", branch: "hermes/x", sha: "abcdef1234567", ts: 1798000100 }], attention: [{ id: "drift:me/e:hermes/x", level: "now", text: "A push to me/e was not from Hermes.", since: 1798000100, repo: "me/e", branch: "hermes/x", sha: "abcdef1234567" }] });
  await b.ev("(hermesGitHub.poll(true),1)"); await sleep(500);
  const twins = await b.ev("document.querySelector('#mind-extra-github [data-repo=\"me/e\"]').className");
  await b.ev("(document.getElementById('view-mind').scrollTop=9999,1)"); await sleep(200);
  const d0 = await row(); await b.move(d0[1], d0[2]); await sleep(100); await more1(4); const d1 = await row();
  check("...also while an alert about that repository stands above it", !/gh-row/.test(twins) && d1[3] === 4 && Math.abs(d1[0] - d0[0]) <= 1, [twins, d0, d1]);
  delete API["/api/github/status"]; delete API["/api/github/changes"];

  console.log("[1180x738, a jump to something in Settings]");
  check("the app comes up", await b.goto(1180, 738));
  SLOW["/api/advisor/state"] = SLOW["/api/models"] = 700; SLOW["/api/prompt/budget"] = 1100;
  await b.goto(1180, 738);
  await b.ev("(hermesHF.open(),1)"); await sleep(2600);
  const hf = await b.ev("(()=>{const q=document.querySelector('.hfx-q'),r=q.getBoundingClientRect();return {focus:document.activeElement===q,top:Math.round(r.top),bottom:Math.round(r.bottom),scroll:document.getElementById('view-mind').scrollTop}})()");
  check("Browse Hugging Face\u2026, before Settings was ever drawn: the search has the keyboard and can be seen", hf.focus && hf.top > 52 && hf.bottom < 738 && hf.scroll > 0, hf);
  Object.keys(SLOW).forEach((k) => { delete SLOW[k]; });
  // the ring says where the jump went: all four sides of it
  const lit = async (sec, row) => { await b.ev("(settingsShow('" + sec + "','" + row + "'),1)"); await sleep(250);
    const r = await b.ev("(()=>{const f=document.querySelector('.set-flash');if(!f)return null;const c=getComputedStyle(f),n=f.nextElementSibling,s=n&&getComputedStyle(n);return {what:f.id||f.dataset.row||f.dataset.advAct,ring:c.animationName,z:c.zIndex,pos:c.position,next:s&&s.zIndex,inset:/inset/.test(c.boxShadow)}})()");
    await sleep(1300); return r; };
  const joined = await lit("models", "mind-extra-toolbudget");
  check("a card with another joined on below it: its ring is over that one", !!joined && joined.what === "mind-extra-toolbudget" && joined.ring === "setflash" && joined.pos !== "static" && joined.z === "1" && joined.next === "auto", joined);
  const more = await lit("models", "advisor-fold"), line = await lit("dictation", "dict-styles");
  check("a line as wide as its card, which cuts off what is outside: the ring is inside", !!more && more.what === "more" && more.ring === "setflashin" && more.inset && !!line && line.what === "dict-styles" && line.ring === "setflashin" && line.inset, [more, line]);

  console.log("[738x492, the settings search]");
  check("the app comes up", await b.goto(738, 492));
  await go("models"); await b.ev("(hermesSide.open()||hermesSide.toggle(),1)"); await sleep(300);
  const list = await b.ev("(()=>{const s=document.getElementById('set-search'),x=document.getElementById('set-hits');s.focus();s.value='an';s.dispatchEvent(new Event('input',{bubbles:true}));x.scrollTop=9999;const h=[...x.querySelectorAll('.set-hit')],l=h[h.length-1],q=l.getBoundingClientRect();" +
    "const on=y=>l.contains(document.elementFromPoint(q.left+q.width/2,y));const r={n:h.length,scrolls:x.scrollTop>0,top:on(q.top+3),bottom:on(q.bottom-3),box:[q.top,q.bottom]};s.value='mo';s.dispatchEvent(new Event('input',{bubbles:true}));r.again=x.scrollTop;return r})()");
  check("the last result can be scrolled to and pressed, all of it", list.n === 8 && list.scrolls && list.top && list.bottom, list);
  check("...and the next search starts at its first one", list.again === 0, list);
  Object.keys(was).forEach((k) => { if (was[k] === undefined) delete API[k]; else API[k] = was[k]; });
}

async function byHand(b) {
  console.log("[the toggle, the shortcut and what is remembered]");
  check("the app comes up", await b.goto(1440, 900));
  await b.ev("(localStorage.clear(),1)");
  check("...afresh", await b.goto(1440, 900));
  await b.ev(LIB);
  const st = () => b.ev("[document.documentElement.dataset.page,document.documentElement.dataset.side,document.getElementById('side-toggle').getAttribute('aria-expanded'),document.getElementById('side-toggle').getAttribute('aria-label')].join()");
  const mid = (sel) => b.ev("(()=>{const r=document.querySelector(" + JSON.stringify(sel) + ").getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()");
  const click = async (sel) => { const p = await mid(sel); await b.move(p[0], 90); await sleep(40); await b.move(p[0], p[1]); await sleep(60);
    const dragged = await b.ev("__side.drags(" + p[0] + "," + p[1] + ")"); if (!dragged) await b.press(p[0], p[1]); await sleep(350); return !dragged; };
  check("a first visit, with room: the Hub, the sidebar beside it", (await st()) === "hub,open,true,Hide sidebar", await st());
  check("a press on the button reaches the page and closes it", (await click("#side-toggle")) && (await st()) === "hub,closed,false,Show sidebar", await st());
  check("...and the next one, at the same spot, opens it", (await click("#side-toggle")) && (await st()) === "hub,open,true,Hide sidebar", await st());
  await b.ev("(document.getElementById('tab-hub').focus(),1)"); await click("#side-toggle"); await click("#side-toggle");
  await b.ev("(setView('agent'),document.getElementById('input').focus(),1)"); await sleep(300); await click("#side-toggle"); await click("#side-toggle");
  check("a press on it leaves the keyboard where it was: the typing goes on", (await st()).startsWith("agent,open") && (await b.ev("document.activeElement.id")) === "input", await b.ev("document.activeElement.id"));
  await b.ev("(setView('hub'),1)"); await sleep(300);
  await b.chord(); await sleep(400);
  check("Control-Command-S closes it", (await st()) === "hub,closed,false,Show sidebar", await st());
  await b.chord(); await sleep(400);
  check("...and opens it", (await st()) === "hub,open,true,Hide sidebar", await st());
  check("Settings is a row of the sidebar", (await click("#tab-mind")) && (await st()).startsWith("mind,open"), await st());
  // a double click on what is elsewhere after the first press: the title that brings the list back
  await click("#side-toggle");
  const was = await mid(".set-panel:not([hidden]) .set-list"); await b.move(was[0], 90); await sleep(40); await b.move(was[0], was[1]); await sleep(60);
  await b.press(was[0], was[1]); await sleep(300);
  const twice = [await st(), await mid(".set-panel:not([hidden]) h2"), await b.ev("__side.drags(" + was + ")")];
  check("the title of a Settings section brings the list back and moves over: the spot it left is not the window's while a double click can still come", twice[0].startsWith("mind,open") && twice[1][0] > was[0] + 60 && !twice[2], [was, twice]);
  await sleep(500);
  check("...and then it is empty ground like any other", await b.ev("__side.drags(" + was + ")"));
  check("...and Agent", (await click("#tab-agent")) && (await st()).startsWith("agent,open"), await st());
  // a focus that goes with the sidebar is on its button
  await b.ev("(document.getElementById('tab-agent').focus(),1)"); await b.chord(); await sleep(400);
  check("closed from the keyboard, with the focus in it: the focus is on the button", (await st()).startsWith("agent,closed") && (await b.ev("document.activeElement.id")) === "side-toggle", await st());
  const all = async () => { const o = []; for (const p of PAGES) { await b.ev("(setView('" + p + "'),1)"); await sleep(80); o.push(await b.ev("document.documentElement.dataset.side")); } return o.join(); };
  check("one choice for the whole app: closed on every page", (await all()) === "closed,closed,closed");
  await b.goto(1440, 900);
  check("...and after a reload, from the first paint", (await all()) === "closed,closed,closed" && (await b.ev("localStorage.getItem('hermes_side')")) === '{"open":false}', await b.ev("localStorage.getItem('hermes_side')"));
  for (const bad of ["{not json", '{"hub":true,"agent":false}', '{"open":"no"}']) {
    await b.ev("(localStorage.setItem('hermes_side'," + JSON.stringify(bad) + "),1)");
    await b.goto(1440, 900);
    check("a stored " + bad + " is no choice: the default", (await all()) === "open,open,open");
  }
}

(async function main() {
  console.log("the sidebar and the window's top row, in the real page (headless Chromium)");
  const missing = NEED.filter((f) => !fs.existsSync(path.join(DASH, f)));
  if (missing.length) skipAll("not all of dashboard/ is present (" + missing.join(", ") + ")");
  if (typeof WebSocket === "undefined") skipAll("this node has no global WebSocket (needs 22+)");
  const chrome = findChrome();
  if (!chrome) skipAll("no Chromium found (set HERMES_CHROME, or `playwright install chromium`)");
  const srv = await serve();
  const base = "http://127.0.0.1:" + srv.address().port;
  let b = null;
  try {
    console.log("  (chromium: " + path.basename(path.dirname(chrome)) + ")");
    b = await openPage(chrome, base);
    for (const [w, h] of SIZES) await atSize(b, w, h);
    await gone(b);
    await slide(b);
    await over(b);
    await resize(b);
    await b.ev("(localStorage.clear(),1)");
    await overlays(b, 738, 492);
    for (const [w, h] of [[1180, 738], [1000, 492]]) await place(b, w, h);
    for (const [w, h] of [[1180, 738], [738, 492]]) await turn(b, w, h);
    await settings(b);
    await byHand(b);
    check("no page error", b.errs.length === 0, b.errs.slice(0, 4));
  } catch (e) {
    check("suite ran", false, String(e && e.stack || e).split("\n").slice(0, 3).join(" | "));
  } finally {
    if (b) b.close();
    srv.close();
  }
  console.log("TESTS " + pass + " passed " + fail + " failed");
  process.exit(fail ? 1 : 0);
})();
