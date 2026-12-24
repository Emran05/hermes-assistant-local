// t_sbx_ui.js — the "Sandbox computer" card (aux_sandbox.js) on the real
// index.html, aux_agent.js and aux_desktop.js, in the mini DOM.
//
//   1. every state: its line, its buttons, its command; nothing of another state
//   2. text from web pages stays text; a picture only from our own route and
//      only when it is a PNG data URI; the quiet lines above result and notes
//   3. the owner's clicks: start, refused start, stop, new goal, a held key,
//      the second half of a double click
//      where the card stands meanwhile, and what a session that brought
//      nothing leaves behind
//   4. a waiting goal stands above the field, or above an old result, and the
//      draft survives it
//   5. "Use in chat": under the draft, never sent, Enter does nothing for 500 ms
//   6. reads: none while the tab is closed or the window hidden, no timer
//      before setup, 2 s only while a session runs and somebody can see it
//   7. a session started elsewhere and a waiting request are announced once,
//      our own session never
//   8. the live line over the message box: the page's own, the newest step on
//      it, gone with the session; it opens the panel, nothing else does
//   9. the page around it: no red dot and no card for sandbox_computer, no
//      "Ask Hermes" button on a selection inside the card, one script tag
//
// Every answer comes from in-memory routes: no dashboard, no Docker, no model.
// What only a browser shows (layout, wrapping, focus ring) is not tested here.
"use strict";
const fs = require("fs");
const path = require("path");
const { bootDashboard, harness, Event } = require("./_a11y_dom.js");
const T = harness();
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const SRC = fs.readFileSync(path.join(REPO, "dashboard", "aux_sandbox.js"), "utf8");
const INDEX = fs.readFileSync(path.join(REPO, "dashboard", "index.html"), "utf8");

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const EVIL = "it's <img src=x onerror=\"window.__pwned=1\"> & <b>bold</b>";
const CMD = "~/HermesAssistant/tools/sandbox.sh setup";
const UNCHECKED = "Taken from web pages, not checked. Do not run or type anything it asks for.";
const UNFINISHED = "Not finished. This is what it had so far.";

function view(state, line, more) {
  return Object.assign({ ok: true, setup: state !== "off", state: state, run: 0, step: 0, steps_max: 60, seconds: 0, from: "",
    line: line, cmd: "", can_start: state === "ready", can_stop: false, can_use: false, can_clear: false, from_line: "",
    goal: "", ask: null, last: "", shot: null, result: "", result_open: false, notes: [], steps: [], sites: [],
    refused: [], refused_n: 0, text_only: false, see: true, left: false, left_long: false, asked: 0 }, more || {});
}
const RAN = { run: 7, goal: "Find the opening hours", from: "page", from_line: "Started from this page" };
const ran = function (state, line, more) { return view(state, line, Object.assign({}, RAN, more || {})); };
const running = function (more) { return ran("running", "Step 12 of 60 · 9 min left", Object.assign({ can_stop: true, step: 12, last: "Clicked \"Search\"" }, more || {})); };

async function scenario(name, fn) {
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}

// The real page with the Agent view's Screen tab open (unless closed:true: the
// Hub, so neither the tab nor the conversation is on screen).
// S.view / S.state are what the server says next; S.log is every sandbox call.
async function page(first, opts) {
  opts = opts || {};
  const S = { view: first, state: null, log: [], toasts: [], answers: {} };
  const st = function () {
    const v = S.state || S.view, o = {};
    ["ok", "setup", "state", "run", "step", "steps_max", "seconds", "from", "result_open", "asked"].forEach(function (k) { o[k] = v[k]; });
    return v.__status || v.__reject ? v : o;
  };
  const post = function (name, dflt) {
    return function (url, init) {
      const body = JSON.parse(init.body || "{}");
      S.log.push([init.method + " " + name, body]);
      const a = S.answers[name];
      return typeof a === "function" ? a(body) : a !== undefined ? a : dflt(body);
    };
  };
  const w = await bootDashboard({
    aux: ["aux_desktop.js", "aux_agent.js", "aux_sandbox.js"],
    routes: Object.assign({
      "/api/sandbox/state": function (u, init) { S.log.push([init.method + " state", null]); return st(); },
      "/api/sandbox/view": post("view", function () { return S.view; }),
      "/api/sandbox/shot": post("shot", function (b) { return { ok: true, n: b.n, uri: PNG }; }),
      "/api/sandbox/start": post("start", function () { return { ok: true, run: 7, state: "starting" }; }),
      "/api/sandbox/stop": post("stop", function () { return { ok: true }; }),
      "/api/sandbox/use": post("use", function () { return { ok: true, text: "FENCED RESULT\n\n" }; }),
      "/api/sandbox/dismiss": post("dismiss", function () { return { ok: true }; }),
      "/api/desktop/shots": { ok: true, shots: [], count: 0, capturable: true },
      "/api/desktop/timeline": { ok: true, available: true, rows: [] }
    }, opts.routes),
    before: function (x) {
      delete x.toast;                                  // the element's name must not hide the page's function
      const real = x.setTimeout;                       // whose timer is it?
      x.setTimeout = function (fn, ms) {
        const id = real.apply(null, arguments);
        if (/aux_sandbox\.js/.test(new Error().stack)) x.__timers[x.__timers.length - 1].sbx = true;
        return id;
      };
    }
  });
  w.toastGo = function (msg, ms, go) { S.toasts.push({ msg: msg, go: go }); };
  S.w = w; S.doc = w.document;
  S.q = function (part) { return S.doc.querySelector('#sbx-card [data-sbx="' + part + '"]'); };
  // what a person sees of one part: "" when it is not drawn
  S.t = function (part) { const e = S.q(part); return e && !e.closest("[hidden]") && e.__rendered !== false ? e.textContent : ""; };
  S.buttons = function () {
    return Array.from(S.doc.querySelectorAll("#sbx-card button")).filter(function (b) { return !b.closest("[hidden]"); }).map(function (b) { return b.textContent; });
  };
  // our timers of the reads (15 s belongs to a call on its way, 16 ms is a frame)
  S.timers = function () { return w.__timers.filter(function (t) { return t.sbx && t.ms > 60 && t.ms !== 15000; }).map(function (t) { return t.ms; }); };
  S.fire = async function (pick) {
    const i = w.__timers.findIndex(function (t) { return t.sbx && pick(t.ms); });
    if (i < 0) return false;
    const t = w.__timers.splice(i, 1)[0]; t.fn.apply(null, t.args); await w.__tick(); return true;
  };
  S.tick = function () { return S.fire(function (ms) { return ms === 2000; }); };
  S.boot = function () { return S.fire(function (ms) { return ms === 5000; }); };
  S.slow = function () { return S.fire(function (ms) { return ms > 15000 && ms <= 30000; }); };
  S.calls = function (name) { return S.log.filter(function (l) { return l[0] === name; }); };
  // Approve answers half a second after its card came into view, on one clock with the events
  w.performance.now = function () { return performance.now(); };
  S.seen = function () { return new Promise(function (go) { setTimeout(go, 560); }); };
  S.click = async function (part, init) { w.__click(S.q(part), init); await w.__tick(); };
  S.hide = async function (on) { S.doc.hidden = on; S.doc.dispatchEvent(new Event("visibilitychange")); await w.__tick(); };
  S.show = async function (v) { S.view = v; await w.hermesSandbox.poll(); await w.__tick(); };
  // the page's own next-frame work (it opens the tab in one)
  S.frame = async function () {
    for (let i = 0; i < 2; i++) {
      w.__timers.filter(function (t) { return !t.sbx && t.ms < 60; }).forEach(function (t) { w.clearTimeout(t.id); t.fn.apply(null, t.args); });
      await w.__tick();
    }
  };
  // the conversation on screen or not (the page's style sheet hides it off the Agent page)
  S.talk = async function (on) {
    const m = S.doc.getElementById("msgs"); S.doc.querySelector(".chatcol").hidden = !on;
    w.__ros.filter(function (o) { return (o.t || []).indexOf(m) >= 0; }).forEach(function (o) { o.cb([], o); });
    await w.__tick();
  };
  S.now = function () { return S.doc.getElementById("sbx-now"); };
  if (opts.closed) await S.talk(false);
  S.openTab = async function () { await S.talk(true); w.setView("desktop"); await S.frame(); };
  if (!opts.closed) await S.openTab();
  return S;
}

(async function () {
  console.log("\n1. every state");
  await scenario("states", async function () {
    const S = await page(view("ready", "A throwaway computer with a web browser. It has none of your files. Never sign in there."));
    const card = S.doc.getElementById("sbx-card");
    T.check("the card is the last thing in the Screen tab and shown", !!card && card.parentNode.id === "rail-screen" && card.parentNode.lastElementChild === card && !card.hidden);
    T.check("it is titled Sandbox computer", /^Sandbox computer/.test(card.querySelector(".desk-h").textContent));
    const table = [
      ["off", view("off", "Not set up. In Terminal, run:", { cmd: CMD }), [], CMD],
      ["stale", view("stale", "It needs a rebuild. In Terminal, run:", { cmd: CMD }), [], CMD],
      ["noengine", view("noengine", "OrbStack is not running. To start it, run:", { cmd: "open -a OrbStack" }), [], "open -a OrbStack"],
      ["ready", view("ready", "A throwaway computer."), ["Start"], ""],
      ["queued", ran("queued", "Starts when the chat reply ends", { can_stop: true }), ["Stop"], ""],
      ["starting", ran("starting", "Starting the browser", { can_stop: true }), ["Stop"], ""],
      ["waiting", ran("waiting", "Waits for the chat", { can_stop: true }), ["Stop"], ""],
      ["stopping", ran("stopping", "Stopping"), [], ""],
      ["finished", ran("finished", "Finished · 14 steps · 4 min", { can_use: true, result: "At nine." }), ["Use in chat", "New goal"], ""],
      ["stopped", ran("stopped", "Stopped after 14 steps", { notes: ["a"] }), ["New goal"], ""],
      ["limit", ran("limit", "It reached its limit", { can_use: true, notes: ["a"] }), ["Use in chat", "New goal"], ""],
      ["stuck", ran("stuck", "It went in circles", { can_use: true, notes: ["a"] }), ["Use in chat", "New goal"], ""],
      ["failed", ran("failed", "The browser did not start."), ["New goal"], ""]
    ];
    for (const row of table) {
      await S.show(row[1]);
      T.check(row[0] + ": line, buttons, command", S.t("line") === row[1].line && JSON.stringify(S.buttons()) === JSON.stringify(row[2]) && S.t("cmd") === row[3],
        [S.t("line"), S.buttons(), S.t("cmd")]);
    }
    await S.show(running({ text_only: true, see: false }));
    T.check("running: the counter, the last step and Stop", S.t("count") === "Step 12 of 60 · 9 min left" && S.t("last") === "Clicked \"Search\"" && JSON.stringify(S.buttons()) === '["Stop"]');
    T.check("the counter is not read out at every step", S.q("line").getAttribute("aria-live") === "polite" && S.t("line") === "Working" && !S.q("count").closest("[aria-live],[role=status]"));
    T.check("who started it, and the goal", S.t("from") === "Started from this page" && S.t("goal") === "Find the opening hours");
    T.check("no pictures / no numbered items is said", S.t("blind") === "This model cannot see pictures, so it reads the text of the page. It cannot see everything on the screen this time.", S.t("blind"));
    await S.show(running({ text_only: true }));
    T.check("...and only what is so", S.t("blind") === "This model cannot see pictures, so it reads the text of the page.", S.t("blind"));
    await S.show(running({ see: false }));
    T.check("a model that sees the picture needs no such line", !S.t("blind") && S.q("nolist") === null, S.t("blind"));
    await S.show(ran("failed", "OrbStack stopped, so the session ended.", { left: true }));
    T.check("a computer that is not gone is said", S.t("left") === "The computer is not gone yet. It should end by itself within 22 minutes.", S.t("left"));
    await S.show(ran("failed", "OrbStack stopped, so the session ended.", { left: true, left_long: true }));
    T.check("one that outlived its own time: what to do", S.t("left") === "The computer is still there. Restart OrbStack.", S.t("left"));
    await S.show(view("ready", "A throwaway computer."));
    T.check("ready again: nothing of the last session is left", !S.t("goal") && !S.t("from") && !S.t("left") && !S.t("more") && S.t("limits") === "Websites can see these words. Up to 60 steps or 20 minutes.", S.t("limits"));
    T.check("the mount is idempotent, and survives the tab being rebuilt", (function () {
      const pane = card.parentNode; S.q("field").value = "my draft";
      S.w.hermesSandbox.mount(pane); S.w.hermesSandbox.mount(pane);
      pane.innerHTML = "<div>rebuilt</div>"; S.w.hermesSandbox.mount(pane);
      return S.doc.querySelectorAll("#sbx-card").length === 1 && pane.lastElementChild === card && S.q("field").value === "my draft";
    })());
    T.check("no page errors", S.w.__errors.length === 0, S.w.__errors.map(String));
  });

  console.log("\n2. text stays text");
  await scenario("page text", async function () {
    const S = await page(ran("finished", EVIL, { goal: EVIL, can_use: true, result: EVIL, result_open: true, from_line: EVIL, steps: [{ i: 1, words: EVIL, ok: false, why: EVIL }],
      sites: [EVIL], refused: [{ h: EVIL, why: EVIL }], refused_n: 3 }));
    const card = S.doc.getElementById("sbx-card");
    T.check("result, goal, step, site and refused name are shown exactly", S.t("result") === EVIL && S.t("goal") === EVIL && S.q("steps").textContent.indexOf(EVIL) >= 0 &&
      S.q("sites").textContent.indexOf(EVIL) >= 0 && S.q("refused").textContent.indexOf("Refused: 3 (" + EVIL) === 0, S.q("refused").textContent);
    T.check("none of it became an element or an attribute", card.querySelectorAll("img").length === 1 && card.querySelectorAll("b").length === 0 &&
      Array.from(card.querySelectorAll("*")).every(function (e) { return Array.from(e.attributes).every(function (a) { return a.value.indexOf("onerror") < 0 && !/^on/.test(a.name); }); }));
    T.check("the file writes no markup", !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(SRC.replace(/\/\/.*$/gm, "")));
    T.check("above a result: not checked, and not finished", S.t("unchecked") === UNCHECKED && S.t("unfinished") === UNFINISHED &&
      card.innerHTML.indexOf(UNCHECKED) < card.innerHTML.indexOf('data-sbx="result"'));
    await S.show(ran("finished", "Finished", { can_use: true, result: "fine" }));
    T.check("a finished result is not called unfinished", S.t("unchecked") === UNCHECKED && !S.t("unfinished"));
    await S.show(ran("stopped", "Stopped after 2 steps", { notes: [EVIL, "two"] }));
    T.check("above notes: not checked; notes are text", S.t("unchecked") === UNCHECKED && S.q("notes").children.length === 2 && S.q("notes").children[0].textContent === EVIL);
    await S.show(ran("failed", "The browser did not start."));
    T.check("nothing found, no such line", !S.t("unchecked") && !S.t("notes"));
    T.check("steps and sites wait behind one closed row", S.q("more").tagName === "DETAILS" && !S.q("more").open);
    T.check("nothing ran", S.w.__pwned === undefined);
    T.check("the words of the real screen are not used", !/\bLive\b|Controlled the screen|\bUndo\b/.test(card.textContent));
  });
  await scenario("pictures", async function () {
    const S = await page(running({ shot: 12 }));
    const img = S.q("picture").querySelector("img");
    T.check("the picture is asked for by number and shown", JSON.stringify(S.calls("POST shot")) === '[["POST shot",{"n":12}]]' && img.getAttribute("src") === PNG && !S.q("picture").hidden);
    T.check("its alt text is ours", img.getAttribute("alt") === "What the sandbox computer shows");
    await S.show(running({ shot: 12 }));
    T.check("the same picture is not fetched twice", S.calls("POST shot").length === 1);
    for (const bad of ["https://example.org/x.png", "javascript:alert(1)", "data:image/svg+xml;base64,PHN2Zz4=", "data:text/html;base64,iVBORw0KGgoAAAA", "data:image/png;base64,iVBORw0KGgo\" onerror=x", "data:image/png;base64,PGh0bWw+", "", null, 5]) {
      S.answers.shot = function (b) { return { ok: true, n: b.n, uri: bad }; };
      const v = running({ shot: 100 + S.calls("POST shot").length });
      await S.show(v);
      T.check("refused as a picture: " + String(bad).slice(0, 40), img.getAttribute("src") === PNG);
    }
    S.answers.shot = function () { return { ok: true, n: 3, uri: PNG.replace("AAAADUlE", "AAAADUlF") }; };
    await S.show(running({ shot: 200 }));
    T.check("an answer for another number is not shown", img.getAttribute("src") === PNG);
    const asked = S.calls("POST shot").length;
    S.answers.shot = { __reject: "down" };
    await S.show(running({ shot: 201 })); await S.w.__tick(40);
    T.check("a picture that gets no answer is asked for once per read, never in a loop", S.calls("POST shot").length === asked + 1, S.calls("POST shot").length - asked);
    S.answers.shot = undefined;
    await S.show(running({ shot: 201 }));
    T.check("the next read asks again", S.calls("POST shot").length === asked + 2);
    S.answers.shot = { __status: 404, body: { ok: false, error: "gone" } };
    await S.show(running({ run: 8, shot: 1 }));
    T.check("another session does not show the last one's picture", !img.getAttribute("src") && S.q("picture").hidden);
  });

  console.log("\n3. the owner's clicks");
  await scenario("start and stop", async function () {
    const S = await page(view("ready", "A throwaway computer."));
    S.answers.start = { __status: 409, body: { ok: false, error: "cooldown", message: "Wait a minute between two sessions." } };
    S.q("field").value = "Find the hours"; S.q("start").focus();
    await S.click("start");
    T.check("a refused start says why under the button and keeps the goal", S.t("msg") === "Wait a minute between two sessions." && S.q("msg").previousSibling === S.q("start").parentNode && S.q("field").value === "Find the hours");
    S.answers.start = { __reject: "down" };
    await S.click("start");
    T.check("no answer is said too", /did not answer/.test(S.t("msg")));
    S.answers.start = undefined; S.view = ran("starting", "Starting the computer", { can_stop: true });
    S.q("start").focus();
    const n = S.calls("POST start").length;
    S.w.__click(S.q("start")); S.w.__click(S.q("start")); await S.w.__tick();
    T.check("two clicks start one session, with the goal as typed", S.calls("POST start").length === n + 1 && S.calls("POST start")[n][1].goal === "Find the hours" && Object.keys(S.calls("POST start")[n][1]).length === 1);
    T.check("the card is read at once and the field is empty again", S.t("line") === "Starting the computer" && S.q("field").value === "" && !S.t("msg"));
    T.check("the focus went to Stop", S.doc.activeElement === S.q("stop"));
    await S.click("stop", { detail: 2 }); await S.click("stop", { detail: 0 });
    T.check("the second half of a double click or a double Enter on Start is not a Stop", S.calls("POST stop").length === 0);
    const clock = S.w.Date.now, t0 = clock();
    S.w.Date.now = function () { return t0 + 700; };
    S.view = ran("stopping", "Stopping");
    S.w.__click(S.q("stop")); S.w.__click(S.q("stop")); await S.w.__tick();
    T.check("Stop stops, once", S.calls("POST stop").length === 1 && S.t("line") === "Stopping" && S.buttons().length === 0);
    S.w.Date.now = clock;
    S.view = ran("stopped", "Stopped after 2 steps");
    await S.tick();
    S.view = view("ready", "A throwaway computer.");
    await S.click("new");
    T.check("New goal clears the session and gives the field", JSON.stringify(S.calls("POST dismiss")) === '[["POST dismiss",{"session":true}]]' && S.doc.activeElement === S.q("field"));
    T.check("a held Enter on a button is one press", S.w.__key(S.q("start"), "Enter", { repeat: true }).defaultPrevented && !S.w.__key(S.q("start"), "Enter").defaultPrevented);
    const c = S.calls("POST start").length; S.q("field").value = "Again";
    S.w.__key(S.q("field"), "Enter"); await S.w.__tick();
    const plain = S.calls("POST start").length;
    S.w.__key(S.q("field"), "Enter", { metaKey: true, repeat: true }); await S.w.__tick();
    const held = S.calls("POST start").length;
    S.w.__key(S.q("field"), "Enter", { metaKey: true }); await S.w.__tick();
    T.check("Enter in the field is a new line, Command-Enter starts, held it does not", plain === c && held === c && S.calls("POST start").length === c + 1);
    T.check("no page errors", S.w.__errors.length === 0, S.w.__errors.map(String));
  });
  await scenario("a stop that fails", async function () {
    const S = await page(running());
    S.answers.stop = { __status: 403, body: { ok: false, error: "owner_only", message: "Only the dashboard window can do this." } };
    await S.click("stop");
    T.check("the reason stands under Stop and Stop stays", S.t("msg") === "Only the dashboard window can do this." && S.q("msg").previousSibling === S.q("top") && S.buttons()[0] === "Stop");
  });

  // the mini DOM has no layout: the card stands 900 px down in a tab 600 px high
  const tall = function (S) {
    const pane = S.doc.getElementById("rail-screen"), card = S.doc.getElementById("sbx-card");
    const at = { stop: 40, use: 700, result: 300 }, box = function (top, high) { return { top: top, bottom: top + high, left: 0, right: 400, width: 400, height: high }; };
    pane.getBoundingClientRect = function () { return box(100, 600); };
    card.getBoundingClientRect = function () { return box(100 + 900 - pane.scrollTop, 760); };
    Object.keys(at).concat("top").forEach(function (k) {
      S.q(k).getBoundingClientRect = function () { return box(100 + 900 - pane.scrollTop + (at[k] || 40), 32); };
    });
    return pane;
  };
  const NEAR = 900 + 700 + 32 + 16 - 600;                 // Use in chat just above the lower edge
  await scenario("the card stays in view", async function () {
    let S = await page(view("ready", "A throwaway computer."));
    let pane = tall(S); pane.scrollTop = 500; S.q("field").value = "x"; S.q("start").focus();
    S.view = ran("starting", "Starting the computer", { can_stop: true });
    await S.click("start");
    T.check("after the owner's own Start the card is at the top of the tab", pane.scrollTop === 900 && S.doc.activeElement === S.q("stop"), pane.scrollTop);
    S.view = running(); await S.tick(); await S.tick();
    T.check("it stays there while it works", pane.scrollTop === 900, pane.scrollTop);
    S.view = ran("finished", "Finished", { can_use: true, result: "At nine." }); await S.tick();
    T.check("at the end the focus is on Use in chat, and that is on screen", S.doc.activeElement === S.q("use") && pane.scrollTop === NEAR, pane.scrollTop);
    pane.scrollTop = 20; await S.show(S.view);
    T.check("after the end the tab is the owner's", pane.scrollTop === 20, pane.scrollTop);

    S = await page(view("ready", "A throwaway computer."));
    pane = tall(S); S.q("field").value = "x"; S.q("start").focus(); S.view = running(); await S.click("start");
    pane.scrollTop = 120; await S.tick();
    T.check("the owner scrolled: nothing pulls them back", pane.scrollTop === 120, pane.scrollTop);
    S.view = ran("finished", "Finished", { can_use: true, result: "At nine." }); await S.tick();
    T.check("...not at the end either", pane.scrollTop === 120 && S.doc.activeElement === S.q("use"), [pane.scrollTop, S.doc.activeElement.getAttribute("data-sbx")]);

    S = await page(running()); pane = tall(S); pane.scrollTop = 500; await S.show(running());
    T.check("a session started elsewhere moves nothing", pane.scrollTop === 500, pane.scrollTop);
    S.q("stop").focus();
    await S.show(ran("finished", "Finished", { can_use: true, result: "At nine." }));
    T.check("...but the focus that goes to Use in chat takes the tab along", S.doc.activeElement === S.q("use") && pane.scrollTop === NEAR, pane.scrollTop);
  });
  await scenario("a session that brought nothing", async function () {
    const LONG = "Compare the opening hours of three libraries. ".repeat(6).trim();
    let S = await page(ran("failed", "Not enough free memory for the model right now.", { goal: LONG }));
    T.check("the whole goal can be read without one step", S.t("more").indexOf(LONG) > 0 && S.q("more").querySelector("summary").textContent === "The whole goal" && !S.t("steps"), S.t("more"));
    await S.show(ran("failed", "OrbStack stopped, so the session ended.", { goal: LONG, steps: [{ i: 1, words: "Opened a page", ok: true, why: "" }] }));
    T.check("with steps it stands under them", S.q("more").querySelector("summary").textContent === "Steps and sites" && S.t("fullgoal") === "Goal: " + LONG);
    await S.show(ran("failed", "Not enough free memory for the model right now."));
    T.check("a short goal needs no such row", !S.t("more"));
    for (const [what, more, want, draft] of [["failed", {}, LONG], ["stopped", {}, LONG], ["failed", {}, "my draft", "my draft"], ["failed", { from: "chat" }, ""], ["finished", { result: "At nine." }, ""]]) {
      S = await page(ran(what, "Over", Object.assign({ goal: LONG }, more)));
      S.q("field").value = draft || "";
      S.view = view("ready", "A throwaway computer.");
      let marked = 0;
      S.q("field").select = function () { marked++; };
      await S.click("new");
      T.check("...and typing " + (want === LONG ? "replaces them" : "adds to what is there"), marked === (want === LONG ? 1 : 0), marked);
      T.check("New goal after " + what + " " + JSON.stringify(more) + (draft ? " with a draft" : "") + ": " + (want ? "the words are there" : "an empty field"),
        S.q("field").value === want && S.doc.activeElement === S.q("field"), S.q("field").value);
    }
    S = await page(ran("failed", "Over", { goal: LONG }));
    S.answers.dismiss = { __reject: "down" };
    await S.click("new");
    T.check("a refused New goal changes nothing", S.q("field").value === "" && /did not answer/.test(S.t("msg")));
  });

  console.log("\n4. a waiting goal");
  await scenario("ask", async function () {
    const S = await page(view("ready", "A throwaway computer."));
    S.q("field").value = "my own draft";
    const ask = { id: "ab".repeat(16), goal: EVIL };
    await S.show(view("ready", "A throwaway computer.", { ask: ask }));
    const html = S.doc.getElementById("sbx-card").innerHTML;
    T.check("it stands above the owner's own field, as text", S.t("askgoal") === EVIL && S.t("asktitle") === "A request is waiting (from Telegram or a program on this Mac). It waits for one hour." && html.indexOf('data-sbx="ask"') < html.indexOf('data-sbx="field"'));
    T.check("the field and its draft stay", S.q("field").value === "my own draft" && JSON.stringify(S.buttons()) === '["Start this","Dismiss","Start"]');
    S.answers.start = { __status: 409, body: { ok: false, error: "busy", message: "A session is already running." } };
    await S.click("askstart");
    T.check("Start this sends its id and nothing else; a refusal stands under it", JSON.stringify(S.calls("POST start")[0][1]) === JSON.stringify({ ask: ask.id }) && S.q("msg").previousSibling === S.q("askstart").parentNode);
    S.view = view("ready", "A throwaway computer.");
    await S.click("askdrop");
    T.check("Dismiss drops it, the draft stays", JSON.stringify(S.calls("POST dismiss")[0][1]) === '{"ask":true}' && !S.t("askgoal") && S.q("field").value === "my own draft");
    S.answers.start = undefined;
    await S.show(view("ready", "A throwaway computer.", { ask: ask }));
    S.view = ran("starting", "Starting the computer", { can_stop: true });
    await S.click("askstart");
    S.view = view("ready", "A throwaway computer."); await S.tick();
    T.check("starting the request does not take the draft", S.q("field").value === "my own draft");
    for (const [st, buttons] of [["finished", ["Use in chat", "New goal"]], ["failed", ["New goal"]], ["noengine", []]]) {
      await S.show(ran(st, "Over", { ask: ask, can_use: st === "finished", result: st === "finished" ? "At nine." : "" }));
      T.check(st + ": the request stands above what was there", S.t("askgoal") === EVIL && !S.t("field") &&
        JSON.stringify(S.buttons()) === JSON.stringify(["Start this", "Dismiss"].concat(buttons)), S.buttons());
    }
    const order = Array.from(S.doc.querySelectorAll("#sbx-card [data-sbx]")).map(function (e) { return e.getAttribute("data-sbx"); });
    T.check("...in the page's order too", order.indexOf("ask") < order.indexOf("goal") && order.indexOf("ask") < order.indexOf("result"));
    await S.show(ran("finished", "Over", { ask: ask, can_use: true, result: "At nine." }));
    let n0 = S.calls("POST start").length;
    S.view = ran("starting", "Starting the computer", { can_stop: true, run: 8 });
    await S.click("askstart");
    T.check("it starts from there", JSON.stringify(S.calls("POST start")[n0][1]) === JSON.stringify({ ask: ask.id }) && S.t("line") === "Starting the computer" && !S.t("askgoal"));
    await S.show(ran("finished", "Over", { ask: ask, can_use: true, result: "At nine." }));
    S.view = ran("finished", "Over", { can_use: true, result: "At nine." }); S.q("askdrop").focus();
    await S.click("askdrop");
    T.check("dismissed there: the old result stays, the focus too", S.t("result") === "At nine." && !S.t("askgoal") && S.doc.getElementById("sbx-card").contains(S.doc.activeElement));
    await S.show(running({ ask: ask }));
    T.check("while a session runs the request waits unseen", !S.t("askgoal"));
    S.w.hermesGitHub = { markHidden: function (t) { return t.replace("\u202e", "\u27e6U+202E\u27e7"); } };
    await S.show(view("ready", "A throwaway computer.", { ask: { id: ask.id, goal: "abc\u202edef" } }));
    T.check("a hidden character in it is made visible", S.t("askgoal") === "abc\u27e6U+202E\u27e7def");
  });

  console.log("\n5. Use in chat");
  await scenario("use", async function () {
    const S = await page(ran("finished", "Finished", { can_use: true, result: "At nine." }));
    const box = S.doc.getElementById("input");
    T.check("the button says what it does", S.q("use").title === "Puts this in your message box, marked as untrusted. Sends nothing.");
    box.value = "My question:\n";
    const sent = function () { return S.w.__fetches.filter(function (f) { return /^\/api\/chat(\?|$)/.test(f.url); }).length; };
    await S.click("use");
    T.check("the text goes under the draft and the box has the focus", box.value === "My question:\n\nFENCED RESULT\n\n" && S.doc.activeElement === box, box.value);
    T.check("the text is the server's, not the card's", box.value.indexOf("At nine.") < 0);
    const e = S.w.__key(box, "Enter"); await S.w.__tick();
    T.check("Enter right after it does nothing", e.defaultPrevented && sent() === 0);
    T.check("another key is not held", !S.w.__key(box, "a").defaultPrevented);
    await S.click("use");
    T.check("a second press does not add it again", box.value.split("FENCED RESULT").length === 2 && S.calls("POST use").length === 1);
    const real = S.w.Date.now, from = real();
    S.w.Date.now = function () { return from + 600; };
    let seen = false; const send = S.w.sendMsg;
    S.w.sendMsg = function () { seen = true; };
    S.w.__run("typeof sendMsg==='function'&&(sendMsg=window.sendMsg)", "t");
    S.w.__key(box, "Enter"); await S.w.__tick();
    T.check("after 500 ms Enter is the owner's again", seen || sent() > 0);
    S.w.Date.now = real; S.w.sendMsg = send;
    // the panel: beside the chat it stays, over the message box it goes
    const rail = S.doc.getElementById("agent-rail"), stage = S.doc.querySelector(".stage"), was = stage.getBoundingClientRect;
    const up = function () { return S.doc.getElementById("ag-railbtn").getAttribute("aria-expanded") === "true"; };
    await S.click("use");
    T.check("a panel beside the chat stays open", up() && !rail.classList.contains("open"));
    S.w.setView("hub"); stage.getBoundingClientRect = function () { return { left: 0, top: 0, width: 800, height: 700, right: 800, bottom: 700 }; };
    S.w.setView("desktop"); await S.frame();
    const over = up() && rail.classList.contains("open");
    await S.click("use");
    T.check("one that lies over the message box is closed", over && !up() && !rail.classList.contains("open") && S.doc.activeElement === box, [over, up()]);
    stage.getBoundingClientRect = was; S.w.setView("desktop"); await S.frame();
    box.value = "";
    S.answers.use = { __status: 409, body: { ok: false, error: "nothing", message: "There is nothing to use." } };
    await S.click("use");
    T.check("nothing to use is said, the box stays", S.t("msg") === "There is nothing to use." && box.value === "");
    T.check("no page errors", S.w.__errors.length === 0, S.w.__errors.map(String));
  });

  console.log("\n6. reads");
  await scenario("timers", async function () {
    let S = await page(view("off", "Not set up. In Terminal, run:", { cmd: CMD }));
    await S.boot();
    T.check("not set up: read when the tab opens, then no timer at all", S.calls("POST view").length === 1 && S.timers().length === 0, [S.log, S.timers()]);

    S = await page(view("ready", "Ready."), { closed: true });
    T.check("tab closed: the card is not read", S.calls("POST view").length === 0);
    await S.boot();
    T.check("set up: only the state is asked, every 30 s", S.calls("POST view").length === 0 && S.calls("GET state").length === 1 && S.timers().length === 1 && S.timers()[0] > 29000, S.timers());
    await S.openTab();
    T.check("the tab opens: one read", S.calls("POST view").length === 1);
    S.w.hermesSandbox.mount(S.doc.getElementById("rail-screen")); await S.w.__tick();
    T.check("the tab's own refresh is not another one", S.calls("POST view").length === 1 && S.timers().every(function (ms) { return ms > 2000; }));

    S = await page(running());
    T.check("a session runs: 2 s", S.timers().indexOf(2000) >= 0);
    await S.tick();
    T.check("and again", S.calls("POST view").length === 2 && S.timers().indexOf(2000) >= 0);
    await S.hide(true);
    T.check("window hidden: no timer", S.timers().filter(function (ms) { return ms !== 5000; }).length === 0, S.timers());
    const n = S.log.length;
    await S.boot();
    T.check("hidden: no read either", S.log.length === n && S.timers().length === 0);
    await S.hide(false);
    T.check("visible again: one read, then 2 s", S.calls("POST view").length === 3 && S.timers().indexOf(2000) >= 0);
    S.doc.getElementById("rail-screen").hidden = true;
    await S.tick();
    T.check("another tab of the panel: the live line still needs them", S.calls("POST view").length === 4 && S.timers().indexOf(2000) >= 0, S.timers());
    await S.talk(false); await S.tick();
    T.check("another page: the 2 s reads end", S.calls("POST view").length === 4 && S.timers().indexOf(2000) < 0 && S.timers().length === 1, S.timers());
    await S.talk(true);
    T.check("back in the conversation: one read, then 2 s", S.calls("POST view").length === 5 && S.timers().indexOf(2000) >= 0, S.timers());
    S.doc.getElementById("rail-screen").hidden = false; S.view = ran("finished", "Finished", { result: "x" });
    S.w.hermesSandbox.mount(S.doc.getElementById("rail-screen")); await S.w.__tick();
    T.check("ended: no 2 s read", S.t("line") === "Finished" && S.timers().indexOf(2000) < 0);

    S = await page(view("ready", "Ready."));
    let old; S.answers.view = function () { return new Promise(function (go) { old = go; }); };
    S.w.hermesSandbox.poll(); await S.w.__tick();
    const late = old; S.answers.view = undefined;
    await S.show(running());
    late(view("ready", "Ready.")); await S.w.__tick();
    T.check("an older answer that comes late changes nothing", S.t("count") !== "" && JSON.stringify(S.buttons()) === '["Stop"]');

    S = await page({ __status: 404, body: { error: "not found" } });
    await S.boot();
    T.check("a dashboard without it: no card, no timer", S.doc.getElementById("sbx-card").hidden && S.timers().length === 0, S.timers());
    S = await page({ __reject: "down" });
    T.check("no answer: said in the card", /did not answer/.test(S.t("err")) && S.buttons().length === 0);
    S = await page(running());
    S.view = { __reject: "down" }; await S.tick();
    T.check("one failed read keeps the card, says so and goes on", S.t("count") === "Step 12 of 60 · 9 min left" && /Could not refresh/.test(S.t("err")) && S.timers().indexOf(2000) >= 0);
    S.view = running(); await S.tick();
    T.check("the next good one clears it", !S.t("err"));
  });

  console.log("\n7. never silent");
  await scenario("announcements", async function () {
    const say = function (S) { return S.toasts.map(function (t) { return t.msg; }); };
    let S = await page(view("ready", "Ready."), { closed: true });
    await S.boot();
    S.state = ran("queued", "", {}); await S.slow();
    T.check("approved but not started yet: nothing is claimed", say(S).length === 0);
    S.state = running(); await S.slow(); await S.slow();
    T.check("a session started elsewhere is announced once", JSON.stringify(say(S)) === '["The sandbox computer has started. Click to open it."]', say(S));
    S.state = ran("finished", ""); await S.slow(); await S.slow();
    T.check("and its end once", say(S).length === 2 && say(S)[1] === "The sandbox computer has finished. Click to open it.");
    S.state = ran("failed", "", { run: 8 }); await S.slow();
    T.check("one that began and ended between two reads is not silent", say(S)[2] === "The sandbox computer has stopped. Click to open it.", say(S));
    S.view = ran("failed", "The browser did not start.", { run: 8 });
    S.toasts[2].go(); await S.frame();
    T.check("the click opens Agent with the Screen tab", S.calls("POST view").length === 1 && S.t("line") === "The browser did not start.");

    S = await page(running(), { closed: true });
    await S.boot(); S.state = ran("finished", "Stopped after 3 steps", { result_open: true }); await S.slow();
    T.check("an open end is called what the card calls it", say(S)[1] === "The sandbox computer has stopped. Click to open it.", say(S));

    // a waiting request: once each, whatever else is on the card
    const ASKED = "A request is waiting for the sandbox computer. Click to open it.";
    S = await page(view("ready", "Ready."), { closed: true });
    await S.boot();
    S.state = view("ready", "Ready.", { asked: 1766400000 }); await S.slow(); await S.slow();
    T.check("a waiting request is announced once", JSON.stringify(say(S)) === JSON.stringify([ASKED]), say(S));
    S.state = view("ready", "Ready."); await S.slow();
    S.state = view("ready", "Ready.", { asked: 1766401000 }); await S.slow();
    T.check("the next one again", say(S).length === 2);
    S.view = S.state = view("ready", "Ready.", { asked: 1766401000, ask: { id: "ab".repeat(16), goal: "Look it up" } });
    S.toasts[1].go(); await S.frame();
    T.check("the click leads to it", S.t("askgoal") === "Look it up");
    S = await page(view("ready", "Ready.", { asked: 1766400000 }), { closed: true });
    await S.boot();
    T.check("one that already waits when the page loads too", JSON.stringify(say(S)) === JSON.stringify([ASKED]), say(S));
    S = await page(running(), { closed: true });
    await S.boot(); S.toasts.length = 0;
    S.state = running({ asked: 1766400000 }); await S.slow();
    T.check("not while a session runs", say(S).length === 0);
    S.state = ran("finished", "", { asked: 1766400000 }); await S.slow();
    const first = say(S).slice(); await S.slow(); await S.slow();
    T.check("after its end, and not over the line that says so", /finished/.test(first[0]) && first.length === 1 && JSON.stringify(say(S).slice(1)) === JSON.stringify([ASKED]), say(S));
    S = await page(view("ready", "Ready."));
    await S.boot();
    S.view = S.state = view("ready", "Ready.", { asked: 1766400000, ask: { id: "ab".repeat(16), goal: "Look it up" } }); await S.slow();
    T.check("with the card on screen it is drawn at the next look, without a line", say(S).length === 0 && S.t("askgoal") === "Look it up", say(S));
    for (const [low, want] of [[500, 0], [700, 1]]) {
      S = await page(view("ready", "Ready."));
      await S.boot();
      const pane = S.doc.getElementById("rail-screen"), box = function (top, high) { return { top: top, bottom: top + high, left: 0, right: 400, width: 400, height: high }; };
      pane.getBoundingClientRect = function () { return box(0, 600); };
      S.doc.getElementById("sbx-card").getBoundingClientRect = function () { return box(300, 700); };
      S.q("top").getBoundingClientRect = function () { return box(320, 30); };
      S.q("ask").getBoundingClientRect = function () { return box(low - 100, 100); };
      S.view = S.state = view("ready", "Ready.", { asked: 1766400000, ask: { id: "ab".repeat(16), goal: "Look it up" } }); await S.slow(); await S.slow();
      T.check(want ? "its buttons are below the edge: said" : "the whole request is on screen: not said", say(S).length === want, say(S));
    }

    S = await page(ran("finished", "", {}), { closed: true });
    await S.boot(); await S.slow();
    T.check("a page that loads after an end says nothing about it", say(S).length === 0);
    S = await page(running(), { closed: true });
    await S.boot();
    T.check("a page that loads into a running one says so", say(S).length === 1);

    S = await page(view("ready", "Ready."));
    await S.boot();
    S.view = ran("starting", "Starting the computer", { can_stop: true }); S.q("field").value = "x";
    await S.click("start"); await S.tick(); await S.tick();
    T.check("our own start is not announced", say(S).length === 0);
    S.doc.getElementById("rail-screen").hidden = true; await S.tick();
    S.state = ran("finished", ""); await S.slow();
    T.check("its end is, when the card is not on screen", JSON.stringify(say(S)) === '["The sandbox computer has finished. Click to open it."]', say(S));
    // the 30 s read comes back between our click and the answer to it, tab closed
    S = await page(view("ready", "Ready."));
    await S.boot();
    let answer; S.answers.start = function () { return new Promise(function (go) { answer = go; }); };
    S.w.__click(S.q("start")); await S.w.__tick();
    const pane = S.doc.getElementById("rail-screen");
    pane.hidden = true; S.w.__ros.filter(function (o) { return (o.t || []).indexOf(pane) >= 0; }).forEach(function (o) { o.cb([], o); });
    S.state = S.view = ran("starting", "Starting the computer", { can_stop: true }); await S.slow();
    const early = say(S).length;
    answer({ ok: true, run: 7, state: "starting" }); await S.w.__tick(); await S.slow();
    T.check("our own start is not announced before its answer, nor after it", early === 0 && say(S).length === 0, say(S));

    S = await page(view("ready", "Ready."));
    S.view = running(); S.state = running(); await S.boot(); await S.w.__tick();
    await S.slow();
    T.check("never while the card is on screen", say(S).length === 0 && S.t("count") !== "", [say(S), S.t("count")]);
  });

  // approved in this page's own chat: the card beside it may not go on offering
  // Start until the next 30 s look
  await scenario("approved in the chat", async function () {
    for (const keys of [["sandbox-computer"], ["recursive delete"], undefined]) {
      let yes = false;
      const S = await page(view("ready", "Ready."), { routes: {
        "/api/history": { messages: [{ role: "user", text: "look it up" }], inflight_job: "J1" },
        "/api/chat/poll": function () {
          return yes ? { ok: true, state: "done", done: true, reply: "Asked for it.", persisted: true }
            : { ok: true, state: "approval", done: false, text: "", status: "", approval: { approval_id: "a1", command: "the goal", pattern_keys: keys } };
        },
        "/api/chat/approve": function () { yes = true; return { ok: true }; }
      } });
      const chat = async function () { for (let i = 0; i < 6; i++) { await S.fire0(); await S.w.__tick(2); } };
      S.fire0 = async function () {
        S.w.__timers.filter(function (t) { return !t.sbx && t.ms <= 700; }).forEach(function (t) { S.w.clearTimeout(t.id); t.fn.apply(null, t.args); });
      };
      S.w.__run("session='c1'"); S.w.__run("loadHistory()"); await chat();
      const ok = S.doc.querySelector("#msgs .approval button.ok"), n = S.log.length;
      await S.seen();
      S.view = running({ from: "chat" }); ok.click(); await chat();
      if (keys && keys[0] === "sandbox-computer")
        T.check("the reply ended: read once, and the card shows the session", S.log.length > n && S.t("count") === "Step 12 of 60 · 9 min left", [S.log.slice(n), S.t("count")]);
      else T.check("another card (" + keys + "): no read", !!ok && S.log.length === n, S.log.slice(n));
    }
  });

  await scenario("an approval the server refuses", async function () {
    for (const [answer, want] of [[{ ok: false, error: "owner_only", message: "Only the dashboard window can do this." }, "Only the dashboard window can do this."],
      [{ ok: false, error: "gone" }, "That approval could not be recorded \u2014 try again."], [null, "That approval could not be recorded \u2014 try again."]]) {
      const S = await page(view("ready", "Ready."), { routes: {
        "/api/history": { messages: [{ role: "user", text: "look it up" }], inflight_job: "J1" },
        "/api/chat/poll": { ok: true, state: "approval", done: false, text: "", status: "", approval: { approval_id: "a1", command: "the goal", pattern_keys: ["sandbox-computer"] } },
        "/api/chat/approve": answer ? { __status: 403, body: answer } : { __reject: "down" }
      } });
      const chat = async function () {
        for (let i = 0; i < 6; i++) {
          S.w.__timers.filter(function (t) { return !t.sbx && t.ms <= 700; }).forEach(function (t) { S.w.clearTimeout(t.id); t.fn.apply(null, t.args); });
          await S.w.__tick(2);
        }
      };
      S.w.__run("session='c1'"); S.w.__run("loadHistory()"); await chat();
      const row = S.doc.querySelectorAll("#msgs .approval .row button");
      await S.seen();
      row[0].click(); await chat();
      T.check("refused (" + (answer ? answer.error : "no answer") + "): says why, and the card stays answerable",
        S.doc.getElementById("toast").textContent === want && S.doc.querySelectorAll("#msgs .approval .row button").length === 2 &&
        !S.doc.querySelector("#msgs .approval button.ok").disabled, S.doc.getElementById("toast").textContent);
    }
  });

  console.log("\n8. the live line");
  await scenario("the live line", async function () {
    const txt = function (S, c) { return S.now() ? S.now().querySelector("." + c).textContent : null; };
    const toasts = function (S) { return S.toasts.map(function (t) { return t.msg; }); };
    let S = await page(view("ready", "Ready."), { closed: true });
    await S.boot(); await S.talk(true);
    T.check("nothing runs: no line, no read", !S.now() && S.calls("POST view").length === 0);
    S.view = S.state = ran("queued", "Starts when the chat reply ends", { can_stop: true, from: "chat" }); await S.slow();
    const l = S.now();
    T.check("approved: it says when it starts", !!l && txt(S, "tn-l") === "Sandbox computer" && txt(S, "tn-on") === "Starts when the chat reply ends" && !txt(S, "tn-s"), l && l.textContent);
    T.check("it is the page's own line, a button right over the message box", l.tagName === "BUTTON" && l.type === "button" && !!l.querySelector(".turn-now .tn-t .tn-a") && l.nextElementSibling === S.doc.querySelector(".chat > .composer"));
    S.view = ran("starting", "Starting the browser", { can_stop: true }); await S.tick();
    T.check("starting: the part", txt(S, "tn-l") === "Starting the sandbox computer" && txt(S, "tn-on") === "Starting the browser");
    S.view = S.state = running({ last: EVIL }); await S.tick();
    T.check("working: the step, how many, and what it did, as text", S.now() === l && txt(S, "tn-l") === "Using the sandbox computer" && txt(S, "tn-s") === "step 12 of 60" && txt(S, "tn-on") === EVIL && !l.querySelector("img,b") && S.w.__pwned === undefined);
    T.check("...and in no attribute", Array.from(l.querySelectorAll("*")).concat(l).every(function (e) { return Array.from(e.attributes).every(function (a) { return a.value.indexOf("onerror") < 0; }); }));
    T.check("the figure stays the turn's: this one has an icon", l.querySelectorAll(".fig svg").length === 1 && S.w.__run("nowLines.length") === 0);
    await S.slow();
    T.check("no toast for a start that the line says", toasts(S).length === 0, toasts(S));
    const wide = S.doc.getElementById("ag-railbtn").getAttribute("aria-expanded");
    T.check("the panel was not opened for the owner", wide === "false");
    S.w.__run("$('msgs').innerHTML=''"); await S.tick();
    T.check("another conversation: it is still there", S.now() === l && l.isConnected);
    S.w.__click(l); await S.frame();
    T.check("a click opens the panel on its Screen tab", S.doc.getElementById("ag-railbtn").getAttribute("aria-expanded") === "true" && S.t("count") === "Step 12 of 60 \u00b7 9 min left", S.t("count"));
    // what is clicked on the line is never under a toast: that stands above both
    const at = function (y, h) { return function () { return { left: 0, right: 700, width: 700, top: y, height: h, bottom: y + h }; }; };
    const box = S.doc.querySelector("#agent-stream .composer"), pop = S.doc.getElementById("toast");
    l.getBoundingClientRect = at(790, 48); box.getBoundingClientRect = at(842, 42);
    S.w.toastPlace();
    T.check("a toast stands above the line", pop.style.bottom === S.w.innerHeight - 790 + 8 + "px", pop.style.bottom);
    l.focus(); S.view = S.state = ran("finished", "Finished", { can_use: true, result: "At nine." }); await S.tick();
    T.check("...and over the message box again when the line goes", pop.style.bottom === S.w.innerHeight - 842 + 8 + "px", pop.style.bottom);
    T.check("over: the line is gone, the focus is in the message box", !S.now() && !l.isConnected && S.doc.activeElement === S.doc.getElementById("input"));
    T.check("no page errors", S.w.__errors.length === 0, S.w.__errors.map(String));

    S = await page(running(), { closed: true });
    await S.boot(); await S.talk(true);
    T.check("it ran before the owner came: read at once", !!S.now() && S.calls("POST view").length === 1);
    S.view = S.state = ran("finished", "Finished", { can_use: true, result: "At nine." }); await S.tick();
    T.check("the end is said, since the card is not on screen", !S.now() && toasts(S).pop() === "The sandbox computer has finished. Click to open it.", toasts(S));
  });

  console.log("\n9. the page around it");
  await scenario("the page", async function () {
    const A = await page(view("ready", "Ready."), { closed: true });
    const tab = A.doc.querySelector('#agent-rail .railtabs b[data-rail="screen"]'), lit = function (tool) {
      A.w.hermesTurns = function () { return { all: [{ job: tool, state: "x", approval: false, step: { tool: tool, state: "running" } }] }; };
      A.w.setAgentState("x"); return tab.classList.contains("live") || A.doc.getElementById("ag-railbtn").hasAttribute("data-cue");
    };
    T.check("sandbox_computer is not the Mac's screen; computer_use still is", lit("sandbox_computer") === false && lit("computer_use") === true);
    T.check("one script tag, right after aux_agent.js", INDEX.split('src="/aux_sandbox.js"').length === 2 && INDEX.indexOf('<script src="/aux_agent.js"></script>\n<script src="/aux_sandbox.js"></script>') > 0);
    const S = await page(ran("finished", "Finished", { can_use: true, result: "Some text of a web page" }));
    const pick = async function (node) {
      Array.from(S.doc.querySelectorAll(".askfloat")).forEach(function (b) { b.remove(); });
      S.w.getSelection = function () { return { toString: function () { return "selected words"; }, anchorNode: node, focusNode: node, rangeCount: 1,
        getRangeAt: function () { return { getBoundingClientRect: function () { return { left: 1, top: 50, right: 2, bottom: 60, width: 1, height: 1 }; } }; } }; };
      const ev = new S.w.MouseEvent("mouseup", { bubbles: true }); S.doc.body.dispatchEvent(ev);
      await S.frame();
      return S.doc.querySelectorAll(".askfloat").length;
    };
    const other = S.doc.createElement("p"); other.textContent = "selected words"; S.doc.body.appendChild(other);
    T.check("a selection elsewhere still offers Ask Hermes", await pick(other.firstChild) === 1);
    T.check("a selection in the card does not", await pick(S.q("result").firstChild) === 0 && await pick(S.q("result")) === 0);
    await S.show(running());
    T.check("nor one on the live line", !!S.now() && await pick(S.now().querySelector(".tn-on").firstChild) === 0);
    T.check("a selection without nodes does not throw", await pick(null) === 1 && S.w.__errors.length === 0, S.w.__errors.map(String));
  });

  T.done();
})();
