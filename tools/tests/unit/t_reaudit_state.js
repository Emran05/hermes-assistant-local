// t_reaudit_state.js — re-audit 2026-12-21, the one agent-state model:
//   * several turns, one winner: an approval waiting beats every other turn,
//     idle is painted only when no turn is left (live-turn-3, live-turn-10)
//   * Awake / Asleep / Paused / Starting / Offline: the same word in the pill,
//     its title and the model menu's row (parity-0, tests-motion-copy-1)
//   * the memory row says what over-limit really does (colour-1)
//   * asking about something keeps the draft (secondary-3); the right-click menu
//     opens on the pointer inside the window (secondary-4)
//   * and the smaller ones beside them: the speed figure, the search panel when
//     nothing answers, the delete question, the row's names, the toasts
//
// Runs the REAL index.html in the mini DOM (_a11y_dom.js); no dashboard.
"use strict";
const { bootDashboard: bootPage, DEFAULT_MODELS, computedValue, harness } = require("./_a11y_dom.js");
const T = harness();
const NB = "\u00a0";
// the harness's named access for id="toast" would shadow index.html's function
// toast() (a browser lets the declaration win)
const bootDashboard = (o) => bootPage(Object.assign({ before: function (w) { delete w.toast; } }, o || {}));

async function scenario(name, fn) {
  console.log(name);
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}
function models(over) { return Object.assign(JSON.parse(JSON.stringify(DEFAULT_MODELS)), over || {}); }
// fire only the timers of one length (the 700 ms poll, the 5 s start watch)
async function fire(w, ms) {
  const due = w.__timers.filter((t) => t.ms === ms);
  due.forEach((t) => { w.__timers.splice(w.__timers.indexOf(t), 1); });
  due.forEach((t) => t.fn.apply(null, t.args));
  await w.__tick();
}
const poll = (o) => Object.assign({ ok: true, state: "running", text: "", status: "", approval: null, done: false, reply: "", err: false, persisted: true, deep: null }, o);
const AP = { approval_id: "a1", command: "rm -rf ~/Downloads/old", description: "recursive delete" };

(async function main() {
  await scenario("two turns, one winner", async function () {
    const jobs = { j1: poll({ state: "running", text: "Let me clear it", status: "using terminal" }), j2: poll({}) };
    const w = await bootDashboard({ routes: {
      "/api/sessions": { sessions: [{ id: "chat-a", title: "First" }, { id: "chat-b", title: "Second" }], total: 2 },
      "/api/chat/poll": (u) => jobs[/job=(\w+)/.exec(u)[1]] } });
    const d = w.document, bead = d.getElementById("p-model"), word = d.getElementById("p-model-t"), pill = d.getElementById("model-pill");
    const seen = []; const prev = w.setAgentState;
    w.setAgentState = w.__run("setAgentState=function(t){__seen.push(t);return __prev(t);}", (w.__seen = seen, w.__prev = prev, "wrap"));
    const waiting = (sid) => { const r = [...d.querySelectorAll("#cs-convos .cs-item")].find((x) => x.dataset.sid === sid); return !!(r && r.querySelector(".cs-wait")); };
    await w.__run("renderChatSide()"); await w.__tick();

    w.__run("session='chat-a'"); const s1 = w.__run("streamJob('j1',null,'chat-a')"); await w.__tick();
    T.check("one turn: its own words in the pill", word.textContent === "Using terminal" && bead.className === "pdot busy", [bead.className, word.textContent]);
    T.check("...and in the title (not only 'Working')", /· Using terminal ·/.test(pill.title), pill.title);

    jobs.j1 = poll({ state: "approval", text: "Let me clear it", status: "using terminal", approval: AP });
    await fire(w, 700);
    T.check("an approval waits: a --warn bead that is not the working one", bead.className === "pdot busy wait", bead.className);
    T.check("...'Waiting for approval' in the pill and its title", /^waiting for approval$/i.test(word.textContent) && /· Waiting for approval ·/.test(pill.title), [word.textContent, pill.title]);
    T.check("...one state per poll, never two", seen.filter((x) => x === "using terminal").length === 1, seen);
    T.check("...and a dot on that conversation's row", waiting("chat-a") && !waiting("chat-b"));

    w.__run("session='chat-b'"); const s2 = w.__run("streamJob('j2',null,'chat-b')"); await w.__tick();
    jobs.j2 = poll({ text: "Working on" }); await fire(w, 700); await fire(w, 700);
    T.check("a second turn, on screen and writing, does not hide the wait", bead.className === "pdot busy wait", [bead.className, word.textContent]);
    let h = w.hermesTurns();
    T.check("hermesTurns(): the winner is the waiting job, both are listed",
      h.winner.job === "j1" && h.winner.session === "chat-a" && h.winner.approval === true && h.winner.state === "waiting for approval" &&
      h.all.length === 2 && h.all.some((t) => t.job === "j2" && t.session === "chat-b" && t.approval === false), h);
    h.all[0].state = "changed by a caller"; h.all.pop();
    T.check("...as copies", w.hermesTurns().all.length === 2 && w.hermesTurns().all.every((t) => t.state !== "changed by a caller"));

    const nulls = seen.filter((x) => x === null).length;
    jobs.j2 = poll({ state: "done", done: true, text: "Working on it. Done.", reply: "Working on it. Done." });
    await fire(w, 700); await s2;
    T.check("the second turn ends: the wait is still what shows, idle is not painted",
      bead.className === "pdot busy wait" && seen.filter((x) => x === null).length === nulls, [bead.className, seen]);
    T.check("...and the page still knows it is busy", w.__run("agentBusy") === true);

    jobs.j1 = poll({ text: "Let me clear it. Gone.", status: "" }); await fire(w, 700);
    T.check("approved: back to the turn's own word, the row's dot gone", bead.className === "pdot busy" && word.textContent === "Writing…" && !waiting("chat-a"), [bead.className, word.textContent]);
    jobs.j1 = poll({ state: "done", done: true, text: "Gone.", reply: "Gone." }); await fire(w, 700); await s1; await w.__tick();
    T.check("the last turn ends: idle once, awake again", seen.filter((x) => x === null).length === nulls + 1 && bead.className === "pdot on" && word.textContent === "Awake", [bead.className, word.textContent]);
    h = w.hermesTurns();
    T.check("...and no turn is left", h.winner === null && h.all.length === 0, h);

    // a stream that throws leaves no turn (and no busy pill) behind
    jobs.j3 = poll({ text: "x", state: "running" });
    const real = w.__run("renderMd"); w.__run("session='chat-b'");
    w.__run("renderMd=function(){throw new Error('boom');}");
    let threw = false; try { await w.__run("streamJob('j3',null,'chat-b')"); } catch (e) { threw = true; }
    w.renderMd = real; await w.__tick();
    T.check("a stream that throws does not leave the pill working", threw && w.hermesTurns().all.length === 0 && bead.className === "pdot on", [threw, bead.className]);
  });

  await scenario("on screen beats elsewhere", async function () {
    const jobs = { a: poll({ text: "A" }), b: poll({ status: "using web_search" }) };
    const w = await bootDashboard({ routes: { "/api/chat/poll": (u) => jobs[/job=(\w+)/.exec(u)[1]] } });
    w.__run("session='s-a'"); w.__run("streamJob('a',null,'s-a')"); w.__run("streamJob('b',null,'s-b')"); await w.__tick(); await fire(w, 700);
    T.check("the conversation on screen wins", w.hermesTurns().winner.job === "a" && w.document.getElementById("p-model-t").textContent === "Writing…");
    w.__run("session='s-b'"); await fire(w, 700);
    T.check("...and follows the screen", w.hermesTurns().winner.job === "b" && w.document.getElementById("p-model-t").textContent === "Using web_search");
  });

  await scenario("the state words", async function () {
    let online = false;
    const w = await bootDashboard({ routes: { "/api/models": models({ starting: true }), "/api/hub": { order: [], widgets: {}, model_online: false },
      "/api/health": () => ({ ok: true, model_online: online }) } });
    const d = w.document, bead = d.getElementById("p-model"), word = d.getElementById("p-model-t"), pill = d.getElementById("model-pill"), menu = d.getElementById("model-menu");
    const row = () => d.querySelector('#model-menu .mmi[aria-current="true"]');
    const all = () => [bead.className, word.textContent, pill.title, row().className, row().querySelector(".act").textContent, w.hermesModelState()];
    await w.__run("loadModels()"); await w.__tick();
    T.check("not online and asked to start: a working bead and 'Starting', never the red one",
      bead.className === "pdot busy starting" && word.textContent === "Starting" && /· Starting ·/.test(pill.title) && w.hermesModelState() === "starting", all());
    T.check("...the menu row says starting, is not 'active' and stays the current one", row().querySelector(".act").textContent === "starting" && row().classList.contains("starting") && !row().classList.contains("on"), all());
    T.check("...one watch, every 5 s", w.__timers.filter((t) => t.ms === 5000).length === 1);
    menu.hidden = false; online = true; await fire(w, 5000); await w.__tick();
    T.check("it answers: awake at the next look, in the open menu too", bead.className === "pdot on" && word.textContent === "Awake" && row().classList.contains("on") && row().querySelector(".act").textContent === "active", all());
    T.check("...and the watch is over", w.__timers.filter((t) => t.ms === 5000).length === 0);
    T.check("starting:true while it answers says nothing", w.hermesModelState() === "awake");

    w.__routes["/api/models"] = models(); await w.__run("loadModels()"); await w.__tick();
    w.__run("setModel(false)"); await w.__tick();
    T.check("not online, not starting: 'Offline' in the pill, its title and the row",
      bead.className === "pdot off" && word.textContent === "Offline" && /· Offline ·/.test(pill.title) && row().querySelector(".act").textContent === "offline" && !row().classList.contains("on") && row().classList.contains("offline"), all());
    T.check("'Unreachable' is retired", !/unreachable/i.test(pill.title));
    w.__run("setModel(undefined)");
    T.check("no answer is not a verdict", bead.className === "pdot off" && w.hermesModelState() === "offline");
    w.__run("setModel(true)"); await w.__tick();
    T.check("back online: 'Awake' in the row, and the model's name over it all along",
      bead.className === "pdot on" && word.textContent === "Awake" && d.getElementById("p-model-n").textContent === "Primary 27B" && row().classList.contains("on"), all());

    for (const [over, cls, wd, act, state] of [[{ idle_suspended: true }, "pdot idle", "Asleep", "asleep", "asleep"], [{ paused: true }, "pdot paused", "Paused", "paused", "paused"]]) {
      w.__routes["/api/models"] = models(over); await w.__run("loadModels()"); await w.__tick();
      T.check(wd + ": one word everywhere", bead.className === cls && word.textContent === wd && pill.title.indexOf("· " + wd + " ·") > 0 && row().querySelector(".act").textContent === act && !row().classList.contains("on") && w.hermesModelState() === state, all());
    }
    online = false; w.__routes["/api/models"] = models({ starting: true }); await w.__run("loadModels()"); await w.__tick();
    T.check("woken from another window (paused, then starting): 'Starting'", bead.className === "pdot busy starting" && w.hermesModelState() === "starting", all());

    w.__routes["/api/models"] = models(); await w.__run("loadModels()"); w.__run("setModel(false)");
    w.__run("setAgentState('Waking the model from sleep — about 30s…')");
    T.check("a turn that is waking the model: 'Starting', not a sentence in the pill", word.textContent === "Starting" && bead.className === "pdot busy starting" && w.hermesModelState() === "starting", all());
    w.__run("setAgentState('writing…')");
    T.check("a running turn is never 'offline'", w.hermesModelState() === "awake" && bead.className === "pdot busy");
    online = true; w.__run("setAgentState(null)"); await w.__tick();
    T.check("the turn it woke for is over: awake, with no red flash kept", bead.className === "pdot on", all());
    T.check("no page error", !w.__errors.length, w.__errors.map(String));
  });

  await scenario("over the memory ceiling", async function () {
    const w = await bootDashboard({ routes: { "/api/models": models({ ram_gb: 52.3, mem: { machine_gb: 64, soft_gb: 50, over: true, override: false } }) } });
    const d = w.document, q = (s) => d.querySelector("#model-menu " + s);
    await w.__run("loadModels()"); await w.__tick();
    T.check("refusing: the refusal, in red", q(".mmmem-warn").textContent === "Over ceiling — new requests are paused to protect your Mac." && q(".mmmem").className === "mmmem over", q(".mmmem").className);
    w.__routes["/api/models"].mem.override = true; await w.__run("loadModels()"); await w.__tick();
    T.check("allowed: it does not say requests are paused", !/paused/.test(q(".mmmem").textContent) && /New requests still run because you allowed over-limit/.test(q(".mmmem-warn").textContent), q(".mmmem-warn").textContent);
    T.check("...as a caution, not the refusal's red", q(".mmmem").classList.contains("allowed") && /--warn/.test(computedValue(w, q(".mmmem"), "background").value) && /--warn/.test(computedValue(w, q(".mmmem-bar i"), "background").value));
    T.check("...the switch still says it is on, without the primary fill", d.getElementById("mm-ovr").getAttribute("aria-checked") === "true" && !/--iris/.test(computedValue(w, d.getElementById("mm-ovr"), "background").value));
    T.check("GB never splits from its figure", q('.mmi[aria-current="true"] .rm2').textContent.indexOf("~19" + NB + "GB RAM") >= 0);
  });

  await scenario("asking about something keeps the draft", async function () {
    const w = await bootDashboard(); const d = w.document, inp = d.getElementById("input");
    inp.value = "Half a question I was\nwriting";
    w.__run("askAbout('AAPL 1.2%')");
    T.check("the new line first, the draft whole under it", inp.value === 'Regarding "AAPL 1.2%" — \n\nHalf a question I was\nwriting', inp.value);
    w.__run("askAbout('Tell me more', true)");
    T.check("...the pop-out's own question too", inp.value === 'Tell me more\n\nHalf a question I was\nwriting', inp.value);
    w.__run("askAbout('Clock 4:52 PM')");
    T.check("...and the question the owner typed there is kept like any draft", inp.value === 'Regarding "Clock 4:52 PM" — \n\nTell me more\n\nHalf a question I was\nwriting', inp.value);
    w.__run("askAbout('Markets')");
    T.check("a line nobody typed, untouched, is replaced and never stacked", inp.value === 'Regarding "Markets" — \n\nTell me more\n\nHalf a question I was\nwriting', inp.value);
    inp.value = 'Regarding "Markets" — why?'; w.__run("askAbout('Battery 80%')");
    T.check("...but one with words after it is a draft", inp.value === 'Regarding "Battery 80%" — \n\nRegarding "Markets" — why?', inp.value);
    inp.value = "  "; w.__run("askAbout('plain', true)");
    T.check("an empty composer just takes it", inp.value === "plain");
  });

  await scenario("the right-click menu and the ask bubble stay in the window", async function () {
    const w = await bootDashboard({ width: 900, height: 600 }); const d = w.document;
    w.scrollY = 1200;
    const proto = w.HTMLElement.prototype, size = { ctxmenu: [240, 80], askfloat: [120, 28] };
    for (const [p, i] of [["offsetWidth", 0], ["offsetHeight", 1]])
      Object.defineProperty(proto, p, { configurable: true, get() { const k = Object.keys(size).find((c) => this.classList && this.classList.contains(c)); return k ? size[k][i] : 0; } });
    const open = (x, y) => { w.__run("showCtx(" + x + "," + y + ",[{icon:'',label:'Expand',fn:function(){}}])"); const m = d.querySelector("body>.ctxmenu"); return [m.style.left, m.style.top]; };
    T.check("it opens at the pointer, fixed to the window", JSON.stringify(open(300, 200)) === '["300px","200px"]' && computedValue(w, d.querySelector("body>.ctxmenu"), "position").value === "fixed", open(300, 200));
    T.check("...clamped by its own size at the far corner", JSON.stringify(open(895, 595)) === '["652px","512px"]', open(895, 595));
    d.dispatchEvent(new w.Event("scroll")); T.check("...and a scroll closes it", !d.querySelector("body>.ctxmenu"));
    w.getSelection = () => ({ toString: () => "a few words", removeAllRanges() {} });
    const ask = async (x, y) => { const e = new w.MouseEvent("mouseup", { bubbles: true }); e.pageX = x; e.pageY = y; d.body.dispatchEvent(e); await fire(w, 10); const b = d.querySelector(".askfloat"); return [b.style.left, b.style.top]; };
    T.check("the ask bubble sits under the pointer", JSON.stringify(await ask(400, 1300)) === '["400px","1314px"]', await ask(400, 1300));
    T.check("...whole at the left and right edges", (await ask(3, 1300))[0] === "68px" && (await ask(899, 1300))[0] === "832px", [await ask(3, 1300), await ask(899, 1300)]);
    T.check("...and over the pointer at the bottom edge", (await ask(400, 1795))[1] === "1753px", await ask(400, 1795));
    const wait = d.createElement("div"); wait.className = "approval"; d.body.appendChild(wait);
    const onCard = async () => { const e = new w.MouseEvent("mouseup", { bubbles: true }); e.pageX = 400; e.pageY = 1300; wait.dispatchEvent(e); await fire(w, 10); return d.querySelector(".askfloat").style.top; };
    T.check("...and over it on a card that waits, never on its buttons", (await onCard()) === "1258px", await onCard());
    wait.remove();
    const card = d.createElement("div"); card.className = "w"; card.setAttribute("tabindex", "0"); d.getElementById("wgrid").appendChild(card);
    let at = null; card.__ctx = (t, x, y) => { at = [x, y]; }; card.getBoundingClientRect = () => ({ left: 100, bottom: 140, top: 100, right: 300, width: 200, height: 40 });
    card.focus(); w.__key(card, "F10", { shiftKey: true });
    T.check("Shift+F10 passes window coordinates on a scrolled page", JSON.stringify(at) === "[108,144]", at);
  });

  await scenario("the speed figure", async function () {
    let now = 1000; const jobs = { r: poll({ text: "x".repeat(400) }) };
    const w = await bootDashboard({ routes: { "/api/chat/poll": () => jobs.r } });
    w.performance.now = () => now;
    const tps = () => w.__run("window.__liveTps"), step = async (o, ms) => { jobs.r = poll(o); now += ms || 700; await fire(w, 700); };
    w.__run("session='s'"); w.__run("streamJob('r',null,'s')"); await w.__tick();
    T.check("text that was there before is not speed", tps() === null, tps());
    await step({ text: "x".repeat(436) }); const a = tps();
    T.check("36 characters in 0.7 s is about 14 tok/s", Math.abs(a - 10 / .7) < .01, a);
    await step({ text: "x".repeat(436), state: "approval", status: "", approval: AP });
    T.check("none while an approval waits", tps() === null);
    for (let i = 0; i < 20; i++) await step({ text: "x".repeat(436), status: "using terminal" });
    T.check("none while a tool runs", tps() === null);
    await step({ text: "x".repeat(472) });
    T.check("...and the pause did not sink it", Math.abs(tps() - a) < .01, tps());
    await step({ text: "x".repeat(480), done: true, state: "done", reply: "x" });
    T.check("over at the end", tps() === null);
  });

  await scenario("the conversation list", async function () {
    const w = await bootDashboard({ routes: { "/api/sessions": { sessions: [{ id: "c1", title: "Trip to Lisbon" }, { id: "c2", title: "T".repeat(200) }], total: 2 } } });
    const d = w.document; await w.__run("renderChatSide()"); await w.__tick();
    const names = [...d.querySelectorAll("#cs-convos .cs-item")].find((x) => x.dataset.sid === "c1").querySelectorAll(".cs-act");
    const lab = [...names].map((b) => b.getAttribute("aria-label"));
    T.check("each row button names its conversation", lab.length >= 3 && lab.every((x) => /conversation: Trip to Lisbon$/.test(x)) && lab.indexOf("Delete conversation: Trip to Lisbon") >= 0, lab);
    const asked = []; w.confirm = (m) => { asked.push(m); return false; };
    await w.__run("cvDeleteRow('c1')"); await w.__run("cvDeleteRow('c2')"); await w.__run("cvDeleteRow('gone')");
    T.check("the delete question names it and says it is final", asked[0] === 'Delete "Trip to Lisbon"? This cannot be undone.', asked[0]);
    T.check("...a long title is cut", asked[1].length < 130 && /…"\? This cannot be undone\.$/.test(asked[1]), asked[1]);
    T.check("...an unknown one is 'this conversation'", asked[2] === "Delete this conversation? This cannot be undone.", asked[2]);
  });

  await scenario("search that does not answer", async function () {
    const w = await bootDashboard({ routes: { "/api/search": { __status: 500 }, "/api/sessions/search": { __status: 500 } } });
    const said = async () => { await w.__run("cvRun('trip')"); await w.__tick(); return w.__run("cvHost()").textContent; };
    let t = await said(); T.check("says so, not 'No matches'", /Search is not answering\. Try again\./.test(t) && !/No matches/.test(t), t);
    w.__routes["/api/search"] = { ok: true, results: [], sources: {} }; t = await said();
    T.check("a real empty answer is still 'No matches'", /No matches/.test(t) && !/not answering/.test(t), t);
  });

  await scenario("the approval toast goes when its page is opened", async function () {
    const w = await bootDashboard({ aux: ["aux_agent.js"] }); const d = w.document, toast = d.getElementById("toast");
    w.__run("setView('hub')"); w.__run("chatApprovalAway()"); await w.__tick();
    T.check("(control) it is up on the Hub", toast.classList.contains("on"));
    w.__run("setView('agent')"); await w.__tick();
    T.check("the Agent tab takes it down", !toast.classList.contains("on") && toast.onclick === null);
    w.__run("setView('hub')"); w.__run("chatApprovalAway()"); w.__run("toast('another line')"); w.__run("setView('agent')"); await w.__tick();
    T.check("...but never another line", toast.classList.contains("on") && toast.textContent === "another line");
  });

  T.done();
})().catch((e) => { console.log("FAIL threw " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
