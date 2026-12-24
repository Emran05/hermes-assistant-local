// t_app_webkit.js — what the pages do for the app's WebKit, and the small
// faults a check of the real pages in it turned up (2026-12-22):
//
//   * a page's width is measured (index.html's hermesRoom -> data-room), never
//     asked with @container: every width a rule asks about is one its box is
//     measured for, and nothing is a size container
//   * writing into the chat never moves a reader who is not at its end, and the
//     same text is not written twice (what is selected in it stays selected)
//   * growing the composer leaves the chat where it was; the toast stands above
//     the composer, and off the buttons of a waiting approval; an emptied search
//     closes its results
//   * Tab reaches every control, arrows draw the ring after a mouse pick too
//   * a tick is the page's own in a reply as well, Quick Ask's copy included
//   * a move the dashboard refused says so; the wake button outlives a redraw,
//     and goes when the model is awake
//   * a waiting approval is the last thing in the conversation, whole at once,
//     and nothing that arrives beside it moves its buttons
//   * the end of a reply takes neither the keyboard nor typed text, in the
//     sidebar's list as well (a row only clicked does not hold it, and a press on
//     one opens it, also when it closes a name field); a key the input method took is no key of the page;
//     one double click is one Send
//   * a Hub card with unsent text takes new data and leaves the text where it is;
//     the briefing is drawn when it is ready, whatever has the focus or is open
//   * Quick Ask, which loads none of index.html, has the same rules
//
// The REAL index.html and aux files in the mini DOM; how it looks and scrolls
// in a browser is tools/tests/browser/t_side_real.js.
"use strict";
const fs = require("fs"), path = require("path");
const DOM = require("./_a11y_dom.js"), { computedValue, harness, MouseEvent } = DOM;
const T = harness();
const DASH = path.join(process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", ".."), "dashboard");
const read = (f) => fs.readFileSync(path.join(DASH, f), "utf8");
const FILES = fs.readdirSync(DASH).filter((f) => /^(aux_.*|expand)\.js$/.test(f)).concat("index.html");
const css = (w, el, p, pseudo) => (computedValue(w, el, p, pseudo || null) || {}).value;
async function scenario(name, fn) {
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}
// the page's own toast(), not the element of that name; replies through the real renderer
const bootDashboard = (o) => DOM.bootDashboard(Object.assign({ before: (w) => { delete w.toast; } }, o, { aux: ["aux_md.js"].concat((o && o.aux) || []) }));
const toast = (w) => w.document.getElementById("toast").textContent;
// every focus() call from here on, with what it was given
function focusLog(w) {
  const log = [];
  let at = w.document.createElement("div");
  while (at && !Object.prototype.hasOwnProperty.call(at, "focus")) at = Object.getPrototypeOf(at);
  const was = at.focus;
  at.focus = function (o) { log.push([this, o]); return was.call(this, o); };
  return { last: () => log[log.length - 1], undo: () => { at.focus = was; } };
}

// the Quick Ask window: its own page, without index.html
async function quickAsk(o) {
  const w = DOM.createWindow({ html: '<!doctype html><html><head></head><body><div id="qa"></div></body></html>', width: 380, height: 460 }), S = { poll: {}, posts: [] };
  const post = (u) => { S.posts.push(u); return S.answer || { ok: true, job: "J1" }; };
  w.__HERMES_QUICKASK__ = true;
  w.__routes = { "/api/health": { ok: true, model_online: true }, "/api/models": { active: "org/M", models: [{ id: "org/M", label: "Test 9B" }] }, "/api/claude/escalate": { enabled: false },
    "/api/update/check": {}, "/api/history": { messages: (o && o.history) || [] }, "/api/clip/actions": { ok: false }, "/api/chat/approve": post, "/api/chat/stop": post,
    "/api/chat/poll": () => Object.assign({ state: "running", text: "", status: "", approval: null, done: false, reply: "", deep: null }, S.poll), "/api/chat": post };
  w.__run(read("aux_md.js"), "aux_md.js"); w.__run(read("aux_quickask.js"), "aux_quickask.js"); await w.__tick(12);
  return Object.assign(S, { w: w, d: w.document, turn: async () => { w.__flushTimers(1); await w.__tick(); } });
}

(async function main() {
  console.log("the pages in the app's WebKit");

  await scenario("Quick Ask", async function () {
    const Q = await quickAsk(), w = Q.w, d = Q.d, box = d.getElementById("qa-in"), go = d.querySelector(".qa-go");
    T.check("(it is up)", !!box && !!go && d.querySelectorAll("button").length > 3);
    w.__key(box, "Tab");
    T.check("Tab reaches every control there too, whatever this Mac's own keyboard setting is", [...d.querySelectorAll("button,textarea,a[href]")].every((n) => n.hasAttribute("tabindex")));
    box.value = "nihongo"; box.dispatchEvent(new w.Event("input", { bubbles: true }));
    w.__key(box, "Enter", { keyCode: 229 }); await w.__tick();
    T.check("the Enter that ends a word of the input method does not send", Q.posts.length === 0 && box.value === "nihongo", Q.posts);
    w.__click(go); await w.__tick(); w.__click(go, { detail: 2 }); await w.__tick();
    T.check("a double click on Send sends, and does not stop what it sent", Q.posts.join() === "/api/chat" && !!go.getAttribute("data-stop"), Q.posts);

    Q.poll = Object.assign({ deep: { state: "thinking" }, text: "Working" }, { state: "approval", approval: { approval_id: "a1", command: "rm x" } });
    await Q.turn();
    const ap = d.querySelector(".qa-appr"), order = () => [...ap.parentNode.children].map((n) => n.className);
    T.check("(an approval waits)", !!ap, d.body.textContent.slice(0, 200));
    T.check("Claude's card goes above it, not between it and the reader", order().indexOf("qa-deep") >= 0 && order().indexOf("qa-deep") < order().indexOf("qa-appr"), order());
    const deny = [...ap.querySelectorAll("button")].find((b) => b.textContent === "Deny"); Q.answer = { ok: true };
    box.blur && box.blur(); deny.focus(); deny.click(); await w.__tick();
    T.check("answered from the keyboard, the field has it next", !ap.isConnected && d.activeElement === box, d.activeElement && d.activeElement.className);
    T.check("no page error", !w.__errors.length, w.__errors.map(String));
  });

  await scenario("Quick Ask, a reply that arrives while an approval waits", async function () {
    const Q = await quickAsk(), w = Q.w, d = Q.d, th = d.querySelector(".qa-th"), kinds = () => [...th.children].map((n) => n.className.replace(/ .*/, "") + (/ bot/.test(n.className) ? " bot" : ""));
    d.getElementById("qa-in").value = "go"; w.__click(d.querySelector(".qa-go")); await w.__tick();
    const AP1 = { state: "approval", approval: { approval_id: "a1", command: "rm x" } };
    Q.poll = AP1; await Q.turn();
    const ap = d.querySelector(".qa-appr");
    // its place: 500 down, plus what has been put above it
    const above = () => 60 * th.querySelectorAll(".qa-turn.bot").length + 90 * th.querySelectorAll(".qa-deep").length + (/written/.test(th.textContent) ? 30 : 0);
    Object.defineProperty(th, "clientHeight", { configurable: true, get: () => 300 });
    Object.defineProperty(th, "scrollHeight", { configurable: true, get: () => 1700 + above() });
    th.getBoundingClientRect = () => ({ top: 0, bottom: 300 });
    ap.getBoundingClientRect = () => ({ top: 500 + above() - th.scrollTop, bottom: 1690 + above() - th.scrollTop });
    T.check("(it waits, with no word of the reply yet)", !!ap && kinds().join() === "qa-turn,qa-appr,qa-line", kinds());
    th.scrollTop = 800; const was = ap.getBoundingClientRect().top;
    Q.poll = Object.assign({ deep: { state: "thinking" } }, AP1); await Q.turn();
    T.check("Claude's card does not move the command under who is reading it", !!th.querySelector(".qa-deep") && ap.getBoundingClientRect().top === was, [was, ap.getBoundingClientRect().top]);
    Q.poll = Object.assign({ deep: { state: "thinking" }, text: "written" }, AP1); await Q.turn();
    T.check("...nor does the reply's first text", /written/.test(th.textContent) && ap.getBoundingClientRect().top === was, [was, ap.getBoundingClientRect().top]);
    T.check("...which goes above the card: that stays last, over the status line", kinds().slice(-2).join() === "qa-appr,qa-line" && kinds().indexOf("qa-turn bot") < kinds().indexOf("qa-appr"), kinds());
    th.scrollTop = 1700 + above() - 300;
    Q.poll = Object.assign({ deep: { state: "done", ok: true, model: "opus", text: "Mine." }, text: "written" }, AP1); await Q.turn();
    T.check("who is at the end, at its buttons, still is", th.scrollTop === 1700 + above(), [th.scrollTop, above()]);
    T.check("no page error", !w.__errors.length, w.__errors.map(String));
  });

  await scenario("widths are measured", async function () {
    const code = (f) => read(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/\s.*$/gm, "");
    T.check("nothing is a size container, and no rule asks one",
      FILES.every((f) => !/@container\b|container-type\s*:|container-name\s*:|[;{"']\s*container\s*:/.test(code(f))),
      FILES.filter((f) => /@container\b|container-type\s*:|container-name\s*:|[;{"']\s*container\s*:/.test(code(f))));
    // the page's widths: every one a rule asks about is in the box's own list
    const lists = (src, re) => { const m = re.exec(src); return m ? m[1].split(",").map(Number) : []; };
    const index = read("index.html"), agent = read("aux_agent.js"), adv = read("aux_advisor.js");
    const have = { ".stage": lists(index, /hermesRoom\(document\.querySelector\('\.stage'\),\[([\d,\s]+)\]/),
      ".w-body": lists(index, /\.w-body'\),\[([\d,\s]+)\]/) };
    const missing = [], other = [];
    let asked = 0;
    FILES.forEach(function (f) {
      const src = read(f).replace(/\\"/g, '"').replace('" + (RAIL_DOCK - 1) + \'"', "").replace("' + (RAIL_DOCK - 1) + '", "1049");
      for (const m of src.matchAll(/:where\((\.stage|\.w-body)(?::not\()?\[data-room~="(\d+)"\]/g)) {
        asked++; if (have[m[1]].indexOf(+m[2]) < 0) missing.push(f + " " + m[1] + " " + m[2]);
      }
      // (the recorder card and the advisor's card, asked as [data-room] alone, measure themselves)
      for (const m of src.matchAll(/([.#][\w-]+)(?::not\()?\[data-room~="/g)) if (![".stage", ".w-body", "#recorder-card"].includes(m[1])) other.push(f + " " + m[1]);
    });
    T.check("every width a rule asks a page or a card about is one it is measured for, and nothing else is asked", asked > 25 && missing.length === 0 && other.length === 0, [asked, missing, other]);
    const own = lists(adv, /hermesRoom\(root, \[([\d,\s]+)\]/), asks = [...adv.replace(/\\"/g, '"').matchAll(/(?::where\(|:not\()\[data-room~="(\d+)"\]/g)].map((m) => +m[1]);
    T.check("...the advisor's own card too", asks.length > 3 && asks.every((n) => own.indexOf(n) >= 0), [own, asks]);
    T.check("...and the page's docking line is the script's", +/var RAIL_DOCK = (\d+)/.exec(agent)[1] - 1 === have[".stage"][0], have[".stage"]);

    const pad = { paddingLeft: "8px", paddingRight: "12px" };
    const w = await bootDashboard({ computedStyle: (el) => (el.id === "padded" ? pad : el.style) }), d = w.document;
    const box = d.createElement("div"); d.body.appendChild(box); box.id = "padded";
    const wide = (n) => { box.__rect = { left: 0, top: 0, width: n, height: 10 }; }, got = () => box.getAttribute("data-room");
    wide(0); w.hermesRoom(box, [560, 480]);
    T.check("a box that is not on screen has no width yet, and matches no rule", got() === "", got());
    wide(580); w.dispatchEvent(new w.CustomEvent("hermes:side"));
    T.check("the sidebar moved: measured at once, its padding left out", got() === "560", got());
    wide(581); w.dispatchEvent(new w.Event("resize"));
    T.check("one px more is over the line", got() === "", got());
    wide(500); (w.__ros || []).filter((o) => (o.t || []).indexOf(box) >= 0).forEach((o) => o.cb([{ target: box }], o));
    T.check("any other change of its width is seen as well: every width it is at or under", got() === "560 480", got());
    wide(0); w.dispatchEvent(new w.Event("resize"));
    T.check("gone from the screen, it keeps what it had", got() === "560 480", got());
    w.__flushTimers(2);
    const ro = (w.__ros || []).find((o) => (o.t || []).indexOf(box) >= 0), log = []; ro.unobserve = (el) => log.push(el === box); ro.observe = (el) => { if (el === box) log.push(el); };
    wide(480); ro.cb([{ target: box }], ro); wide(470); ro.cb([{ target: box }], ro);
    T.check("(no rule changes: it stays observed)", log.length === 0, log.length);
    wide(600); ro.cb([{ target: box }], ro);
    T.check("other rules may give it another height: not observed again before the next frame, or the page has an error", got() === "" && log.length === 1 && log[0] === true, [got(), log.length]);
    w.__flushTimers(2); T.check("...and then it is", log.length === 2 && log[1] === box, log.length);

    // where the figures fold: one width for each, in the box's list
    const at = (f, what) => [...read(f).matchAll(/\[data-room~=\\?"(\d+)\\?"\]\) (\.[\w-]+)/g)].filter((m) => m[2] === what).map((m) => m[1]).join();
    T.check("Overview's four figures fold at 640px of page (six digits fit in a quarter of it above that), the vitals at 496: not before", /^640(,640)*$/.test(at("index.html", ".growth")) && at("aux_metrics.js", ".vt-grid") === "496", [at("index.html", ".growth"), at("aux_metrics.js", ".vt-grid")]);
  });

  await scenario("the chat keeps its reader", async function () {
    let poll = { text: "Hello **there**, reader." };
    const w = await bootDashboard({ routes: { "/api/chat/poll": () => Object.assign({ state: "writing", done: false }, poll), "/api/history": { messages: [] } } });
    const d = w.document, m = d.getElementById("msgs");
    let high = 1000;
    Object.defineProperty(m, "scrollHeight", { configurable: true, get: () => high });
    Object.defineProperty(m, "clientHeight", { configurable: true, get: () => 400 });
    const write = (at, moved) => { high = 1000; m.scrollTop = at; const keep = w.__run("chatStick()"); high = 1400; m.scrollTop = moved; keep(); return m.scrollTop; };
    T.check("a reader at the end is taken to the new end", write(600, 600) === 1400, m.scrollTop);
    T.check("...one above it stays, however little, also when the browser moved them", write(590, 590) === 590 && write(480, 210) === 480 && write(100, 100) === 100, m.scrollTop);
    m.scrollTop = 600; high = 1000; w.__run("chatAtEnd()"); high = 1090;
    { const keep = w.__run("chatStick()"); high = 1200; keep(); }
    T.check("...and one at the end is still at it after something grew below unasked", m.scrollTop === 1200, m.scrollTop);

    m.scrollTop = 0; high = 1000;
    w.__run("globalThis.__done=streamJob('J1',addBubble('','bot',false),session)");
    const turn = async () => { w.__flushTimers(1); await w.__tick(); };
    await turn();
    const strong = m.querySelector(".bubble.bot .md strong");
    T.check("(a reply is streaming)", !!strong && !!m.querySelector(".turn-now"));
    await turn(); await turn();
    T.check("the same text again is not written again: what is selected in it stays", m.querySelector(".bubble.bot .md strong") === strong);
    poll = { text: "Hello **there**, reader.", reply: "Hello **there**, reader.", done: true, state: "done", ok: true };
    await turn(); await turn();
    T.check("...nor when it is the whole reply: only the live line goes", m.querySelector(".bubble.bot .md strong") === strong && !m.querySelector(".turn-now"));

    // the box is measured at height:auto, which gives the chat that room for a moment
    const box = d.getElementById("input");
    Object.defineProperty(box, "scrollHeight", { configurable: true, get: () => { m.scrollTop = 510; return 60; } });
    high = 1000; m.scrollTop = 600; box.value = "one\ntwo"; box.dispatchEvent(new w.Event("input", { bubbles: true }));
    T.check("a second line in the composer leaves the chat where it was", m.scrollTop === 600 && box.style.height === "60px", [m.scrollTop, box.style.height]);
  });

  // a conversation with a turn under way; `poll` is what the next poll answers
  async function turnPage(o) {
    const S = { poll: {}, posts: [] }, post = (u, i) => { S.posts.push(u); return S.answer || { ok: true, job: "J1" }; };
    const w = await bootDashboard(Object.assign({ aux: ["aux_agent.js"] }, o, { routes: Object.assign({
      "/api/chat/poll": () => Object.assign({ state: "running", text: "", status: "", approval: null, done: false, reply: "", persisted: true, deep: null }, S.poll),
      "/api/history": { messages: [] }, "/api/chat/approve": post, "/api/chat/stop": post, "/api/chat": post }, (o || {}).routes) }));
    const m = w.document.getElementById("msgs");
    let high = 1000;
    Object.defineProperty(m, "scrollHeight", { configurable: true, get: () => high });
    Object.defineProperty(m, "clientHeight", { configurable: true, get: () => 400 });
    S.high = (n) => { high = n; }; S.turn = async (n) => { for (let i = 0; i < (n || 1); i++) { w.__flushTimers(1); await w.__tick(); } };
    S.end = () => { S.poll = { state: "done", done: true, ok: true, text: "All done.", reply: "All done." }; return S.turn(3); };
    return Object.assign(S, { w: w, d: w.document, m: m });
  }
  const AP = { state: "approval", approval: { approval_id: "a1", command: "rm -rf ~/Downloads/old", description: "recursive delete" } };

  await scenario("a waiting approval", async function () {
    const P = await turnPage(), w = P.w, d = P.d, m = P.m;
    w.__run("setView('agent')"); await w.__tick();
    P.poll = { text: "I will look first." };
    w.__run("streamJob('J1',addBubble('','bot',false),session)"); await P.turn();
    const tool = d.createElement("div"); tool.className = "showin-group"; m.appendChild(tool);
    P.poll = Object.assign({ text: "I will look first." }, AP); await P.turn();
    const ap = d.querySelector("#msgs .approval"), last = [...m.children].pop();
    T.check("it comes after the tools the turn already used", !!ap && ap === last && [...m.children].indexOf(ap) > [...m.children].indexOf(tool), [...m.children].map((n) => n.className));
    T.check("...and stays the last thing there whatever is drawn beside it", css(w, m, "flex-direction") === "column" && css(w, ap, "order") === "1", css(w, ap, "order"));

    // the line at the top of the page leads to it
    let y = -700;                                     // where the card's bottom is, from the end of what is shown
    m.getBoundingClientRect = () => ({ top: 0, bottom: 400, left: 0, right: 700, width: 700, height: 400 });
    m.scrollTop = 0; P.high(3000);
    ap.getBoundingClientRect = () => ({ top: 1900 - m.scrollTop, bottom: 2100 - m.scrollTop, left: 0, right: 700, width: 700, height: 200 });
    const line = d.querySelector("#ag-s2 button");
    T.check("the line that says an action waits is a button", !!line && /needs your answer/.test(line.textContent), d.getElementById("ag-s2").outerHTML);
    line.click(); y = ap.getBoundingClientRect();
    T.check("...and it brings the card's buttons into view", y.bottom <= 400 && y.top >= 0, y);

    // Claude's answer lands while it waits, above it
    let above = 0;
    m.scrollTop = 1600; w.__run("chatAtEnd()");
    ap.getBoundingClientRect = () => ({ top: 1900 + above - m.scrollTop, bottom: 2100 + above - m.scrollTop, left: 0, right: 700, width: 700, height: 200 });
    const was = ap.getBoundingClientRect().top, md = w.renderMd;
    w.renderMd = function (s) { above = 640; P.high(3640); return md(s); };
    w.hermesDeep("J1", d.querySelector("#msgs .bubble.bot"), { state: "done", ok: true, text: "A long answer.", model: "opus" });
    T.check("Claude's answer does not move its buttons", ap.getBoundingClientRect().top === was, [was, ap.getBoundingClientRect().top]);
    w.renderMd = md;
    m.scrollTop = 200; w.__run("chatAtEnd()");
    w.hermesDeep("J2", d.querySelector("#msgs .bubble.bot"), { state: "done", ok: true, text: "Another.", model: "opus" });
    T.check("...nor a reader who is further up", m.scrollTop === 200, m.scrollTop);

    // answered from the keyboard: the keyboard goes on to the message box
    await P.turn(2); await new Promise((r) => setTimeout(r, 520));   // Approve waits half a second (t_approve_hold.py)
    const ok = ap.querySelector("button"); ok.focus(); ok.click(); await w.__tick();
    T.check("answered from the keyboard, the message box has it next", !ap.isConnected && d.activeElement === d.getElementById("input"), d.activeElement && d.activeElement.outerHTML.slice(0, 80));
    T.check("(it was sent once)", P.posts.filter((u) => /approve/.test(u)).length === 1, P.posts);
  });

  await scenario("the end of a reply", async function () {
    const widgets = { tasks: { meta: { title: "Tasks", size: "card", cat: "life" }, data: { tasks: [] } } };
    const P = await turnPage({ routes: { "/api/hub": () => ({ order: ["tasks"], widgets: widgets, model_online: true }) } }), w = P.w, d = P.d, box = d.getElementById("input");
    await w.__run("renderHub()"); await w.__tick();
    const field = () => d.querySelector("#wgrid .newtask"), send = async () => { P.poll = { text: "Working" }; box.value = "go"; w.__run("sendMsg()"); await w.__tick(); await P.turn(); };
    await send(); field().focus(); field().value = "buy mil";
    await P.end();
    T.check("a task being typed keeps its text and the keyboard", field().value === "buy mil" && d.activeElement === field(), [field().value, d.activeElement && d.activeElement.id]);
    d.body.focus(); if (d.activeElement && d.activeElement.blur) d.activeElement.blur();
    widgets.tasks.data = { tasks: [{ id: 1, text: "new", done: false }] };
    await w.__run("refreshHub()"); await w.__tick();
    T.check("...and after the owner went elsewhere without adding it", field().value === "buy mil", field().value);
    field().value = ""; await w.__run("refreshHub()"); await w.__tick();
    T.check("emptied, the card takes what is new again", /new/.test(d.querySelector("#wgrid .w").textContent), d.querySelector("#wgrid .w").textContent);
    w.__run("setView('agent')"); await w.__tick();
    await send(); if (d.activeElement && d.activeElement.blur) d.activeElement.blur();
    // the row under a finished reply is drawn after it
    const rows = () => P.m.querySelectorAll(".esc-row").length, n = rows();
    Object.defineProperty(P.m, "scrollHeight", { configurable: true, get: () => 1000 + 36 * rows() });
    P.m.scrollTop = P.m.scrollHeight - 400; w.__run("chatAtEnd()");
    await P.end();
    T.check("who is at its end sees the row under it as well", rows() === n + 1 && P.m.scrollTop === P.m.scrollHeight, [n, rows(), P.m.scrollTop, P.m.scrollHeight]);
    T.check("nothing else had the keyboard: the message box gets it back", d.activeElement === box, d.activeElement && d.activeElement.id);

    // Stop takes Send's place the moment the turn starts
    P.poll = { text: "Working" }; box.value = "once more"; P.posts.length = 0;
    w.__click(d.getElementById("send")); await w.__tick();
    const stop = d.getElementById("stopbtn");
    T.check("(Stop is where Send was)", !stop.hidden && d.getElementById("send").hidden);
    w.__click(stop, { detail: 2 }); await w.__tick();
    T.check("the second click of a double click on Send is no Stop", P.posts.join() === "/api/chat", P.posts);
    P.answer = { ok: true }; w.__click(stop); await w.__tick();
    T.check("...a click on Stop is", P.posts.join() === "/api/chat,/api/chat/stop", P.posts);
    await P.end();
  });

  await scenario("the end of a reply, and the sidebar's list", async function () {
    let names = { a: "First", b: "Second" };
    const list = () => ({ sessions: Object.keys(names).map((id) => ({ id: id, title: names[id] })), total: 2 });
    const P = await turnPage({ routes: { "/api/sessions": list, "/api/sessions/meta": (u, i) => { const b = JSON.parse(i.body); names[b.session] = b.title; return { ok: true, title: b.title }; } } }), w = P.w, d = P.d, box = d.getElementById("input");
    w.QUICK_ACTIONS = [{ label: "Plan my day", prompt: "plan" }];
    w.__run("session='a'"); w.__run("setView('agent')"); await w.__tick(); await w.__tick();
    d.getElementById("cs-tools").hidden = false;
    const row = (id) => [...d.querySelectorAll("#cs-convos .cs-item")].find((e) => e.dataset.sid === id);
    const send = async () => { P.poll = { text: "Working" }; box.value = "go"; w.__run("sendMsg()"); await w.__tick(); await P.turn(); };
    for (const [what, at] of [["a conversation", () => row("b").querySelector(".t")], ["its Pin button", () => row("b").querySelector(".cs-pin")], ["a tool", () => d.querySelector("#cs-tools .cs-item")]]) {
      await send(); const was = at(); was.focus(); await P.end();
      T.check("the keyboard on " + what + ": it is still there", !was.isConnected && d.activeElement === at(), d.activeElement && (d.activeElement.id || d.activeElement.className));
    }
    // a mouse click is not :focus-visible, which the mini DOM has to be told
    for (const [what, at] of [["a conversation", () => row("b").querySelector(".t")], ["a tool", () => d.querySelector("#cs-tools .cs-item")]]) {
      await send(); const was = at(), real = was.matches.bind(was); was.matches = (s) => s !== ":focus-visible" && real(s); was.focus(); await P.end();
      T.check("a mouse click on " + what + ": the message box has the keyboard, not the row", !was.isConnected && d.activeElement === box, d.activeElement && (d.activeElement.id || d.activeElement.className));
    }
    await send(); row("b").querySelector(".ren").click();
    const field = d.querySelector("#cs-convos .cs-rename"); field.value = "Trip pla";
    await P.end();
    T.check("a name being typed stays, and the keyboard with it", field.isConnected && field.value === "Trip pla" && d.activeElement === field, d.activeElement && (d.activeElement.id || d.activeElement.className));
    field.value = "Trip plans"; w.__key(field, "Enter"); await w.__tick(); await w.__tick();
    T.check("...and Enter saves it", names.b === "Trip plans" && row("b").querySelector(".t").textContent === "Trip plans", [names, row("b").textContent]);
    row("b").querySelector(".ren").click(); names.a = "First, by the agent";
    await w.__run("renderChatSide()"); w.__key(d.querySelector("#cs-convos .cs-rename"), "Escape"); await w.__tick(); await w.__tick();
    T.check("...left with Esc, the list shows what came meanwhile, and the title has the keyboard", row("a").querySelector(".t").textContent === names.a && d.activeElement === row("b").querySelector(".t"), [row("a").textContent, d.activeElement && d.activeElement.className]);
    for (const [what, name] of [["with nothing changed", ""], ["with a new name", "Trip notes"]]) {
      row("b").querySelector(".ren").click(); await w.__run("renderChatSide()");
      const inp = d.querySelector("#cs-convos .cs-rename"), to = row("a"); if (name) inp.value = name;
      w.__run("session='b'"); d.__press = to; inp.blur(); await w.__tick(); w.__flushTimers(600); await w.__tick();
      const stood = to.isConnected; d.__press = null; if (stood) to.click(); await w.__tick(); w.__flushTimers(60); await w.__tick(); await w.__tick();
      T.check("a press on another row closes the name field " + what + ": the row stands until the button is up, and opens", stood && w.__run("session") === "a" && !to.isConnected && row("a").classList.contains("on") && (!name || row("b").querySelector(".t").textContent === name), [stood, w.__run("session"), row("b").textContent]);
    }
    T.check("no page error", !w.__errors.length, w.__errors.map(String));
  });

  await scenario("a Hub card in use, and new data", async function () {
    const meta = (t) => ({ title: t, size: "card", cat: "life" }), hub = { order: ["tasks", "folders"], model_online: true, widgets: {
      folders: { meta: meta("Folder Access"), data: { dirs: ["/a"] } },
      tasks: { meta: meta("Tasks"), data: { tasks: [{ id: 1, text: "Milk", done: false }] } } } };
    const posts = []; let refuse = null;
    const w = await bootDashboard({ routes: { "/api/hub": () => JSON.parse(JSON.stringify(hub)), "/api/tasks": async (u, i) => { posts.push(JSON.parse(i.body)); if (refuse) { await refuse; return { __status: 500, body: {} }; } hub.widgets.tasks.data.tasks[0].done = true; return { ok: true }; },
      "/api/access": () => { hub.widgets.folders.data.dirs = ["/a", "/b"]; return { ok: true }; } } }), d = w.document;
    const card = (id) => d.querySelector('#wgrid .w[data-id="' + id + '"]'), task = card("tasks").querySelector(".newtask"), dir = card("folders").querySelector(".newdir"), run = async (code) => { await w.__run(code); await w.__tick(); };
    const away = () => { if (d.activeElement && d.activeElement.blur) d.activeElement.blur(); };
    const eggs = () => task.isConnected && task.value === "eggs", whole = () => eggs() && dir.isConnected && dir.value === "~/Doc";
    task.value = "eggs"; dir.value = "~/Doc"; away();
    hub.widgets.tasks.data.tasks.push({ id: 2, text: "By the agent", done: false }); hub.widgets.folders.data.dirs = ["/a", "/new"];
    await run("refreshHub()");
    T.check("text not sent yet does not keep new data off its card", /By the agent/.test(card("tasks").textContent) && card("tasks").querySelector(".meta").textContent === "2 open" && /\/new/.test(card("folders").textContent), [card("tasks").textContent, card("folders").textContent]);
    T.check("...and is still in the same field", whole(), [task.isConnected, task.value, dir.isConnected, dir.value]);
    task.focus(); hub.widgets.tasks.data.tasks.push({ id: 3, text: "Another", done: false }); await run("refreshHub()");
    T.check("...with the caret in it as well", /Another/.test(card("tasks").textContent) && whole() && d.activeElement === task, card("tasks").textContent);
    away(); const tick = card("tasks").querySelector(".task-check"); tick.focus(); w.__key(tick, "Enter"); await w.__tick(); await w.__tick();
    T.check("a task ticked off erases nothing typed on any card", posts.length === 1 && posts[0].op === "toggle" && card("tasks").querySelector(".task-check").getAttribute("aria-checked") === "true" && whole(), [posts, task.value, dir.value]);
    away(); card("folders").querySelector(".adddir").click(); await w.__tick(); await w.__tick();
    T.check("a folder granted leaves its field, and only that one", /\/b/.test(card("folders").textContent) && card("folders").querySelector(".newdir").value === "" && eggs(), [card("folders").textContent, task.value]);
    task.focus(); hub.order.reverse(); await run("refreshHub()");
    T.check("the cards drawn in another order: the text and the caret go with theirs", d.querySelector("#wgrid .w") === card("folders") && eggs() && d.activeElement === task, [task.isConnected, d.activeElement && d.activeElement.tagName]);
    hub.widgets.tasks.data = { error: "TimeoutError" }; await run("refreshHub()");
    T.check("a card whose data did not come keeps text and rows", eggs() && /Another/.test(card("tasks").textContent), card("tasks").textContent);
    for (const [what, code] of [["the card", "refreshHub()"], ["the whole Hub", "renderHub()"]]) {
      hub.widgets.tasks.data = { tasks: [] }; let answer; refuse = new Promise((ok) => { answer = ok; });
      const f = card("tasks").querySelector(".newtask"); f.value = "call mum"; w.__key(f, "Enter"); await run(code);
      const now = card("tasks").querySelector(".newtask"); answer(); await w.__tick(); await w.__tick();
      T.check("a task refused after " + what + " was drawn again is back in the field that is there now", !f.isConnected && now.isConnected && now.value === "call mum", [f.isConnected, now.value]);
      now.value = "";
    }
    T.check("no page error", !w.__errors.length, w.__errors.map(String));
  });

  await scenario("the briefing, when it is ready", async function () {
    const hub = { order: ["briefing"], model_online: true, widgets: { briefing: { meta: { title: "Briefing", size: "wide", cat: "agent" }, data: { reply: "Old news.", generating: false } } } };
    const w = await bootDashboard({ routes: { "/api/hub": () => JSON.parse(JSON.stringify(hub)), "/api/briefing/refresh": { ok: true }, "/api/briefing": () => ({ generating: hub.wait }) } }), d = w.document;
    const card = () => d.querySelector('#wgrid .w[data-id="briefing"]'), away = () => { if (d.activeElement && d.activeElement.blur) d.activeElement.blur(); };
    const brief = () => card().querySelector(".w-body"), again = () => card().querySelector(".meta button"), every = w.setInterval;
    for (const [what, set, held] of [["the keyboard still on Regenerate", () => again().focus(), () => d.activeElement === again()],
      ["the Widget Center open", () => { away(); d.getElementById("wcenter").hidden = false; }, () => !d.getElementById("wcenter").hidden],
      ["Customize on", () => { d.getElementById("wcenter").hidden = true; w.__run("setHubEditing(true)"); }, () => w.__run("hubEditing") === true]]) {
      let poll = null; w.setInterval = (f) => { poll = f; return -1; };
      hub.wait = true; hub.widgets.briefing.data = { reply: "", generating: true };
      again().click(); await w.__tick(); w.setInterval = every;
      const waits = !!poll && !!brief().querySelector(".skel"); set();
      hub.wait = false; hub.widgets.briefing.data = { reply: "News: " + what + ".", generating: false }; await poll(); await w.__tick();
      T.check("the new briefing is drawn with " + what, waits && brief().textContent.trim() === "News: " + what + "." && held(), [waits, brief().textContent, d.activeElement && d.activeElement.tagName]);
    }
    // Regenerate again while the finished briefing is still being read
    w.__run("setHubEditing(false)"); const polls = []; w.setInterval = (f) => polls.push(f) - 100;
    const press = async () => { hub.wait = true; again().click(); await w.__tick(); }, ready = (t) => { hub.wait = false; hub.widgets.briefing.data = { reply: t, generating: false }; };
    await press(); ready("Second."); const reading = polls[0](); await press(); await reading;
    ready("Third."); if (polls[1]) await polls[1](); w.setInterval = every; await w.__tick();
    T.check("asked for again while the last one is being read: that one is waited for and drawn too", polls.length === 2 && brief().textContent.trim() === "Third.", [polls.length, brief().textContent]);
    T.check("no page error", !w.__errors.length, w.__errors.map(String));
  });

  await scenario("the toast and the composer", async function () {
    const w = await bootDashboard({ height: 800, aux: ["aux_agent.js"] }), d = w.document, t = d.getElementById("toast");
    w.__run("toast('On the Hub')");
    T.check("on the Hub it stands where the page puts it", t.style.bottom === "" || t.style.bottom === undefined, t.style.bottom);
    w.__run("setView('agent')"); await w.__tick();
    d.querySelector("#agent-stream .composer").__rect = { left: 300, top: 700, width: 600, height: 84 };
    w.__run("toast('On the Agent page')");
    T.check("on the Agent page it is above the composer, not over its box and Send", parseInt(t.style.bottom, 10) === w.innerHeight - 700 + 8, [t.style.bottom, w.innerHeight]);
    d.querySelector("#agent-stream .composer").__rect.top = 640;
    d.getElementById("input").dispatchEvent(new w.Event("input", { bubbles: true }));
    T.check("...and goes up with it as the box grows", parseInt(t.style.bottom, 10) === w.innerHeight - 640 + 8, t.style.bottom);
    w.__run("setView('hub')"); await w.__tick();
    T.check("...and back down on another page", t.style.bottom === "", t.style.bottom);
  });

  await scenario("the toast and a waiting approval", async function () {
    const P = await turnPage({ height: 492 }), w = P.w, d = P.d, m = P.m, t = d.getElementById("toast");
    w.__run("setView('agent')"); await w.__tick();
    d.querySelector("#agent-stream .composer").__rect = { left: 257, top: 421, width: 432, height: 42 };
    m.__rect = { left: 257, top: 90, width: 464, height: 287 }; t.__rect = { left: 365, top: 335, width: 249, height: 78 };
    w.__run("streamJob('J1',addBubble('','bot',false),session)"); await P.turn(); w.__run("toast('One line',9000)");
    const top = () => w.innerHeight - parseInt(t.style.bottom, 10) - 78;
    T.check("(a line is up, over the composer)", top() === 421 - 8 - 78, top());
    P.poll = AP; await P.turn();
    T.check("the approval's buttons come where that line was: it goes to the top of the chat", !!m.querySelector(".approval") && top() === 98, top());
    w.__run("toastGo('An action in another conversation is waiting for your approval. Click to open it.',9000,()=>{},'x')");
    T.check("...as does the next, which would have taken the click meant for Deny", top() === 98, top());
    [...m.querySelectorAll(".approval button")].find((b) => b.textContent === "Deny").click(); await w.__tick(); w.__run("toast('Later')");
    T.check("answered: the next line is over the composer again", !m.querySelector(".approval") && top() === 421 - 8 - 78, top());
  });

  await scenario("the conversation list and its search", async function () {
    const w = await bootDashboard({ aux: ["aux_agent.js"], routes: {
      "/api/sessions": { sessions: [{ id: "a", title: "First" }, { id: "b", title: "Second" }], total: 2 },
      "/api/search": { ok: true, q: "sec", results: [{ id: "chat:b", source: "chat", title: "Second", ts: 0, snippet: "sec", mark_start: 0, mark_len: 3, ref: "b" }], sources: { chat: 1 } } } });
    const d = w.document, q = d.getElementById("cs-q"), find = d.getElementById("cvfind");
    w.__run("session='a'"); w.__run("setView('agent')"); await w.__tick(); await w.__tick();
    const open = () => [...d.querySelectorAll("#cs-convos .cs-item.on")].map((e) => e.dataset.sid).join();
    T.check("(the open conversation is marked)", open() === "a", open());
    const pick = d.getElementById("sessions"); pick.value = "b"; await pick.onchange({ target: { value: "b" } }); await w.__tick(); await w.__tick();
    T.check("another one picked in the chat head is marked in the sidebar", open() === "b", open());
    // the chat head's New stands in for the sidebar's while that is closed
    for (const id of ["newchat", "cs-new"]) {
      await pick.onchange({ target: { value: "b" } }); await w.__tick(); await w.__tick();
      d.getElementById(id).click(); await w.__tick(); await w.__tick();
      T.check("a new one started with #" + id + ": the sidebar marks that, not the one before", !open().split(",").includes("b") && w.__run("session") !== "b", [open(), w.__run("session")]);
    }
    await pick.onchange({ target: { value: "b" } }); await w.__tick(); await w.__tick();

    const tools = d.getElementById("cs-tools"); tools.classList.add("whole"); tools.style.setProperty("max-height", "30%");
    T.check("a section opened by hand where there is little room is all there, not a third of the column", css(w, tools, "max-height") === "none", css(w, tools, "max-height"));

    const type = async (s) => { q.value = s; q.dispatchEvent(new w.Event("input", { bubbles: true })); w.__flushTimers(3); await w.__tick(); await w.__tick(); };
    q.focus(); await type("sec");
    T.check("(typing in the sidebar's search shows results)", !find.hidden && d.getElementById("cvfind-list").children.length > 0);
    const down = (el) => el.dispatchEvent(new w.MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
    down(q);
    T.check("a press in the field you are typing in leaves them there", !find.hidden && q.value === "sec", [find.hidden, q.value]);
    down(d.getElementById("msgs"));
    T.check("...one anywhere else puts them away", find.hidden);
    await type("se"); T.check("(they are back)", !find.hidden);
    await type("");
    T.check("emptied, the results close: no empty strip is left over the chat", find.hidden && d.getElementById("cvfind-list").innerHTML === "", d.getElementById("cvfind-list").innerHTML.slice(0, 120));
  });

  await scenario("the keyboard", async function () {
    const w = await bootDashboard({ aux: ["aux_settings_shell.js", "aux_prefs.js", "aux_trust.js"] }), d = w.document;
    const extra = d.createElement("div");
    extra.innerHTML = '<button id="k1">a</button><a id="k2" href="#">b</a><a id="k3">c</a><summary id="k4">d</summary><input id="k5" type="checkbox"><button id="k6" tabindex="-1">e</button>';
    d.body.appendChild(extra);
    const bare = () => [...d.querySelectorAll(":is(button,a[href],summary,input,select,textarea)")].filter((e) => !e.hasAttribute("tabindex")).length;
    w.__key(d.body, "a"); w.__key(d.body, "Tab", { metaKey: true });
    T.check("(controls that do not name their place)", bare() > 20, bare());
    const ev = w.__key(d.body, "Tab");
    T.check("Tab: every control on the page can be reached, whatever this Mac's own keyboard setting is", bare() === 0 && !ev.defaultPrevented, bare());
    T.check("...one that took itself out stays out, and a word that is no link stays one", d.getElementById("k6").getAttribute("tabindex") === "-1" && !d.getElementById("k3").hasAttribute("tabindex"));

    // Copy and Branch: one message's are Tab stops, not every message's
    w.__run("for(let i=0;i<20;i++)addBubble('m'+i,i%2?'bot':'user',!!(i%2),i)");
    const stops = () => [...d.querySelectorAll("#msgs .msg-copy,#msgs .msg-branch")].filter((n) => n.getAttribute("tabindex") === "0"), all = [...d.querySelectorAll("#msgs .bubble")];
    w.__key(d.body, "Tab");
    T.check("in a long conversation the last message's two buttons are the only ones in the Tab order", stops().length === 2 && stops().every((n) => all[19].contains(n)), stops().length);
    const copy = all[19].querySelector(".msg-copy"), branch = all[19].querySelector(".msg-branch");
    copy.focus(); w.__key(copy, "ArrowUp"); T.check("Up goes to the same button of the message before", all[17].contains(d.activeElement) && d.activeElement.className === "msg-copy", d.activeElement.className);
    branch.focus(); w.__key(branch, "ArrowUp"); w.__key(d.activeElement, "Tab");
    T.check("...and Tab goes on from there", stops().length === 1 && all[18].contains(stops()[0]), stops().length);

    // a key the input method took (WebKit's last Enter: only the 229 tells)
    const q = d.getElementById("cs-q"), seen = [];
    d.addEventListener("keydown", (e) => seen.push(e.key));
    q.value = "garden"; q.focus();
    w.__key(q, "Escape", { isComposing: true, keyCode: 229 }); w.__key(q, "Enter", { keyCode: 229 });
    T.check("Escape or Enter inside a word the input method is making is not the page's", q.value === "garden" && seen.length === 0, [q.value, seen]);
    w.__key(q, "Escape"); T.check("...a plain Escape still empties the search", q.value === "", q.value);

    // the ring: WebKit draws none for a script's focus() after a mouse press
    const log = focusLog(w), ring = () => !!(log.last() && log.last()[1] && log.last()[1].focusVisible);
    try {
      const pill = d.getElementById("model-pill"); pill.click(); await w.__tick(); await w.__tick();
      w.__key(d.querySelector("#model-menu .mmi") || pill, "ArrowDown");
      T.check("an arrow in the model menu asks for the ring", ring(), String(log.last() && log.last()[0].className));
      w.__run("setView('mind')"); await w.__tick(); await w.__tick();
      const item = d.querySelector("#set-nav .set-item,#set-nav button"); item.focus();
      T.check("(a plain focus does not)", !ring());
      w.__key(item, "ArrowDown");
      T.check("...one in the Settings list", d.activeElement !== item && ring(), d.activeElement && d.activeElement.id);
    } finally { log.undo(); }
    const plain = [];
    [["aux_trust.js", /opts\[next\]\.focus\(([^)]*)\)/g], ["aux_agent.js", /tabs\[n\]\.focus\(([^)]*)\)/g], ["aux_settings_shell.js", /bs\[to\]\.focus\(([^)]*)\)/g],
      ["aux_prefs.js", /setSegBtns\[order\[n\]\]\.focus\(([^)]*)\)/g]].forEach(function (x) {
      const calls = [...read(x[0]).matchAll(x[1])];
      if (!calls.length || !calls.every((c) => /focusVisible: true/.test(c[1]))) plain.push(x[0]);
    });
    T.check("...and every other row of choices the arrows walk", plain.length === 0, plain);

    const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true, detail: 1 });
    d.getElementById("side-toggle").dispatchEvent(press);
    T.check("pressing the sidebar's button leaves the caret in the text being typed", press.defaultPrevented);
  });

  await scenario("ticks and rings", async function () {
    const w = await bootDashboard(), d = w.document;
    const add = (cls, html) => { const e = d.createElement("div"); e.className = cls; e.innerHTML = html; d.body.appendChild(e); return e; };
    const md = add("bubble bot", '<div class="md">' + w.__run("renderMd('- [x] booked\\n- [ ] paid\\n- plain')") + "</div>"), li = [...md.querySelectorAll("li")];
    T.check("(a reply with a task list)", li.length === 3 && md.querySelectorAll('.md-task input[type="checkbox"]').length === 2, md.innerHTML);
    T.check("a task has its tick for a bullet, and an ordinary item keeps its own", /\.md ul>li:has\(>\.md-task\)\{list-style:none\}/.test(read("index.html")) &&
      li.map((x) => [...x.children].some((c) => c.classList.contains("md-task"))).join() === "true,true,false", md.innerHTML);
    T.check("...at full strength, though it cannot be clicked", css(w, li[0].querySelector("input"), "opacity") === "1", css(w, li[0].querySelector("input"), "opacity"));
    const index = read("index.html"), quick = read("aux_quickask.js").replace(/\\"/g, '"'), TICK = /url\("data:image\/svg\+xml,[^"]*M4 8\.5 7 11\.5 12 5[^"]*"\)/;
    T.check("the tick is drawn once in the page's sheet", index.split(TICK.exec(index)[0]).length === 2, index.split(TICK.exec(index)[0]).length - 1);
    T.check("Quick Ask, a window of its own, draws the same tick", TICK.test(quick) && TICK.exec(quick)[0] === TICK.exec(index)[0]);
    // the box itself, as each window computes it: its size, edge, corner, fill and mark
    const Q = await quickAsk({ history: [{ role: "bot", text: "- [x] a\n- [ ] b" }, { role: "bot", text: "- [x] c", deep: { model: "opus", ms: 1 } }] });
    const drawn = (w1, box) => ["-webkit-appearance", "width", "height", "border", "border-radius", "background", "border-color"].map((p) => css(w1, box, p) || "none").concat(["width", "height", "margin", "background"].map((p) => css(w1, box, p, "::before")));
    const [on, off] = md.querySelectorAll("input"), qa = [...Q.d.querySelectorAll(".qa-b .md-task input")], deep = Q.d.querySelector(".qa-deep .md-task input");
    T.check("...in the same box, ticked and not", qa.length === 2 && drawn(w, on).join() === drawn(Q.w, qa[0]).join() && drawn(w, off).slice(0, 7).join() === drawn(Q.w, qa[1]).slice(0, 7).join(), [drawn(w, on), qa[0] && drawn(Q.w, qa[0])]);
    T.check("...in Claude's answer too, and with no bullet in either", !!deep && drawn(Q.w, deep).join() === drawn(w, on).join() && /\}ul>li:has\(>\.md-task\)\{list-style:none\}/.test(quick), deep && drawn(Q.w, deep));
    T.check("forced colours, which drop a fill, get the system's own box and dot", [index, quick].every((s) => /@media ?\(forced-colors:active\)\{\s*[^}]*appearance:auto\}[\s"',]*[^}]*::before\{content:none\}/.test(s)));

    const pad = add("w", '<div class="w-body"><textarea class="notespad"></textarea></div>').querySelector("textarea"); pad.focus();
    T.check("the Scratchpad's ring is inside it: its card scrolls and would cut the top off", css(w, pad, "outline") === "2px solid var(--iris)" && css(w, pad, "outline-offset") === "-2px" && css(w, pad, "box-shadow") === "none",
      ["outline", "outline-offset", "box-shadow"].map((p) => css(w, pad, p)));
    // one left and right edge: the column's own width less its side padding
    const gh = read("aux_github.js"), col = /\.ghr-col\{width:100%;max-width:(\d+)px;margin:0 auto;padding:24px (\d+)px/.exec(gh);
    const inner = col && +col[1] - 2 * +col[2], foot = /\.ghr-foot-in\{[^}]*?max-width:(\d+)px/.exec(gh.replace(/"\s*\+\s*(\/\/.*)?\n\s*"/g, "")), msg = /\.ghr-msg\{max-width:(\d+)px/.exec(gh);
    T.check("the GitHub review's buttons end where its columns do", !!foot && !!msg && +foot[1] === inner && +msg[1] === inner, [inner, foot && foot[1], msg && msg[1]]);
  });

  await scenario("a widget that could not be moved", async function () {
    const widgets = {}; ["clock", "tasks"].forEach((id) => { widgets[id] = { meta: { title: id, size: "card", cat: "life" }, data: {} }; });
    let hubs = 0;
    const w = await bootDashboard({ routes: { "/api/hub": () => { hubs++; return { order: ["clock", "tasks"], widgets: widgets, model_online: true }; } } }), d = w.document;
    d.getElementById("edit-toggle").click(); await w.__tick();
    for (const [name, bad, redraws] of [["refused", { __status: 400, body: { error: "x" } }, 1], ["unanswered", { __reject: "Failed to fetch" }, 0]]) {
      w.__routes["/api/layout"] = bad; const n = hubs, errs = w.__errors.length;
      w.__run("toast('')");
      await w.__run("layoutOp({op:'move',id:'tasks',dir:'up'})"); await w.__tick();
      T.check(name + (redraws ? ": it says so, and the Hub is drawn as the dashboard has it" : ": it says so, and nothing is drawn over what is there"),
        /Could not move that widget/.test(toast(w)) && /did not answer/.test(toast(w)) === !redraws && hubs - n === redraws && w.__errors.length === errs, [toast(w), hubs - n]);
    }
    const wc = d.getElementById("wcenter"); wc.hidden = false;
    const press = (detail) => wc.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: detail }));
    press(2); T.check("the second press of a double click on Add widget does not close what the first opened", !wc.hidden);
    press(1); T.check("...a press beside it does", wc.hidden);
  });

  await scenario("a sleeping model and the wake button", async function () {
    const now = Date.now() / 1000, row = (id, who, bucket) => ({ id: "message:" + id, source: "message", sender: who, title: who, preview: "Can you call me?", summary: "Can you call me?", bucket: bucket, reason: "asks a question", received_at: now, ts: now, handle: "+15550100" });
    const data = { ok: true, now: [row("1", "Dana", "now")], today: [row("2", "Sam", "today")], later: [], never_count: 0, counts: { now: 1, today: 1, later: 0, never: 0 }, sources: { message: true }, metrics: {}, generated_at: now };
    const w = await bootDashboard({ aux: ["aux_needsyou.js"], routes: { "/api/needsyou": data, "/api/needsyou/seen": { ok: true }, "/api/agent/wake": { ok: true },
      "/api/needsyou/act": { ok: false, error: "model asleep", wakeable: true },
      "/api/hub": { order: ["needsyou"], model_online: true, widgets: { needsyou: { meta: { title: "Needs you", size: "wide", cat: "assistant" }, data: data } } } } }), d = w.document;
    await w.__run("renderHub()"); await w.__tick();
    const card = () => d.querySelector('#wgrid .w[data-id="needsyou"] .w-body'), act = (a) => card().querySelector('button[data-a="' + a + '"]');
    T.check("(a row that can be answered)", !!act("draft"), card().innerHTML.slice(0, 400));
    act("draft").click(); await w.__tick(); await w.__tick();
    T.check("the model is asleep: the row offers to wake it", !!act("wake") && /asleep/.test(card().textContent), card().textContent.slice(0, 300));
    const more = [...card().querySelectorAll("button")].find((b) => /^Today/.test(b.textContent.trim()));
    T.check("(there is a group to open)", !!more); more.click(); await w.__tick();
    T.check("...and still does after the list was drawn again", !!act("wake"));
    T.check("...a button that says whose row it is, as the others do", act("wake").getAttribute("aria-label") === "Wake the model: Dana", act("wake").getAttribute("aria-label"));
    w.__routes["/api/agent/wake"] = { __status: 409, body: { ok: false, pausing: true } };
    act("wake").click(); await w.__tick(); await w.__tick();
    T.check("refused: it does not say the model is waking, and can be pressed again", /Could not wake the model/.test(card().textContent) && !!act("wake"), card().textContent.slice(0, 300));
    w.__routes["/api/agent/wake"] = { ok: true };
    act("wake").click(); await w.__tick(); await w.__tick();
    T.check("pressed: the model is woken, and the row says so", w.__fetches.filter((f) => f.url === "/api/agent/wake").length === 2 && /waking/i.test(card().textContent) && !act("wake"), card().textContent.slice(0, 300));
    act("draft").click(); await w.__tick(); await w.__tick();
    const today = () => [...card().querySelectorAll("button")].find((b) => /^Today/.test(b.textContent.trim())), again = async () => { today().click(); await w.__tick(); };
    w.__run("agentIdle=true"); await again();
    T.check("(asleep again, and the page knows)", !!act("wake"));
    w.__run("agentIdle=false;modelOnline=true"); await again();
    T.check("the model woke some other way: neither the words nor the button are left", !act("wake") && !/asleep/.test(card().textContent), card().textContent.slice(0, 300));
  });
  T.done();
})();
