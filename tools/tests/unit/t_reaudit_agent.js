// t_reaudit_agent.js — re-audit 2026-12-21, the Agent page:
//   * a step never invents a success code, and nothing says "running" while
//     the owner's answer is awaited (live-turn-0, live-turn-7)
//   * steps are drawn only in their own conversation (live-turn-2)
//   * coming back to Agent shows the waiting approval, else where the reader
//     was, else the end (live-turn-1)
//   * the state line after a turn is the model's own state again, and says one
//     thing while an approval waits (live-turn-4, live-turn-5)
//   * Flight Recorder rows open from the keyboard (keyboard-a11y-2)
//   * the rail with Undo is reachable at 1280px and below (placement-2)
//   * the clipboard sheet's disabled buttons are readable (r2-11), and the
//     sheet is a dialog (keyboard-a11y-4)
//   * and the smaller ones beside them
//
// Runs the REAL index.html with the REAL aux modules in the mini DOM
// (_a11y_dom.js); no dashboard.
"use strict";
const { bootDashboard: bootPage, computedValue, harness } = require("./_a11y_dom.js");
const T = harness();
// the harness's named access for id="toast" would shadow index.html's toast()
const boot = (aux, routes, o) => bootPage(Object.assign({ aux: aux, routes: routes || {}, before: function (w) { delete w.toast; } }, o || {}));

async function scenario(name, fn) {
  console.log(name);
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}
async function fire(w, ms) {
  const due = w.__timers.filter((t) => t.ms === ms);
  due.forEach((t) => { w.__timers.splice(w.__timers.indexOf(t), 1); });
  due.forEach((t) => t.fn.apply(null, t.args));
  await w.__tick();
}
const poll = (o) => Object.assign({ ok: true, state: "running", text: "", status: "", approval: null, done: false, reply: "", err: false, persisted: true, deep: null }, o);
const DONE = { state: "done", done: true, text: "Done.", reply: "Done." };
const AP = { approval_id: "a1", command: "rm -rf ~/Downloads/old", description: "recursive delete" };
const jobRoute = (jobs) => (u) => jobs[/job=(\w+)/.exec(u)[1]];
const css = (w, el, prop, env) => (computedValue(w, el, prop, null, env) || {}).value;

(async function main() {
  await scenario("one turn: a tool, an approval, a denial", async function () {
    // (the steps are what the server sends: hermes_rpc._Steps; how the lines look is t_live_turn.js)
    const cmd = (o) => Object.assign({ id: "s1", tool: "terminal", kind: "running", label: "Running a command", detail: "rm -rf old", at: 1, ms: null, state: "running" }, o);
    const jobs = { j1: poll({ status: "using terminal", submitted: true, elapsed: 2, steps: [cmd()] }) };
    const w = await boot(["aux_agent.js"], { "/api/chat/poll": jobRoute(jobs) });
    const d = w.document, hero = d.getElementById("agent-hero"), s1 = d.getElementById("ag-s1"), s2 = d.getElementById("ag-s2");
    const line = () => d.querySelector("#msgs .turn-now"), rows = () => Array.from(d.querySelectorAll("#msgs .ts")).map((r) => r.textContent), ticker = d.getElementById("agent-ticker");
    w.__run("setView('agent')"); await w.__tick();
    w.__run("session='chat-a'"); const turn = w.__run("streamJob('j1',null,'chat-a')"); await w.__tick();
    T.check("a running command is said once, in the live line", d.querySelectorAll("#msgs .turn-now").length === 1 && /^Running a command.*rm -rf old$/.test(line().textContent) && !rows().length, [line() && line().textContent, rows()]);
    T.check("...the panel's line says the same", s1.textContent === "Running a command" && s2.textContent === "rm -rf old", [s1.textContent, s2.textContent]);
    T.check("...and the ticker is on the line", css(w, ticker, "display") !== "none", css(w, ticker, "display"));

    jobs.j1 = poll({ state: "approval", status: "using terminal", submitted: true, elapsed: 3, steps: [cmd()], approval: AP }); await fire(w, 700); await fire(w, 700);
    T.check("while the owner's answer is awaited nothing says it runs", line().textContent === "Waiting for your approval" && !rows().length, [line().textContent, rows()]);
    T.check("...the state line says only that", hero.getAttribute("data-sig") === "await" && s1.textContent === "Waiting for approval" && !/terminal|running|writ/i.test(s2.textContent), [s1.textContent, s2.textContent]);
    T.check("...and 'Nothing needs you right now' is off it", css(w, ticker, "display") === "none", css(w, ticker, "display"));

    jobs.j1 = poll({ text: "I did not run it.", status: "", submitted: true, elapsed: 6, steps: [cmd({ state: "blocked", ms: 4000 })] }); await fire(w, 700);
    T.check("denied: it did not run, and no exit code and no success is claimed",
      rows().length === 1 && /^Did not run rm -rf old/.test(rows()[0]) && /not allowed$/.test(rows()[0]) && !/exit|done|\bok\b|4\.0s/.test(rows()[0]), rows());
    T.check("the reply streams: 'Writing', with no detail left from the tool", s1.textContent === "Writing" && s2.textContent === "" && !s1.title, [s1.textContent, s2.textContent, s1.title]);

    const row = (o) => { const e = d.createElement("div"); e.innerHTML = w.__run("stepHTML")(cmd(Object.assign({ ms: 900 }, o))); return e.querySelector(".ts-r"); };
    const real = row({ state: "ended", exit: 0 }), bad = row({ state: "failed", exit: 2 }), other = row({ state: "ended", tool: "web_search", kind: "searching" });
    T.check("a real code is still shown", /^exit 0/.test(real.textContent) && !real.querySelector(".bad") && /^failed, exit 2/.test(bad.textContent) && !!bad.querySelector(".bad"), [real.textContent, bad.textContent]);
    T.check("...and a step that is over does not say 'done' either", other.textContent === "0.9s", other.textContent);

    jobs.j1 = poll(DONE); await fire(w, 700); await turn; await w.__tick();
    T.check("no page error", !w.__errors.length, w.__errors.map(String));
  });

  await scenario("Claude helped: the line comes back when the turn is over", async function () {
    const jobs = { j1: poll({ status: "using terminal" }) };
    const w = await boot(["aux_agent.js"], { "/api/chat/poll": jobRoute(jobs),
      "/api/claude/bridge": () => ({ ok: true, enabled: true, recent: [{ ts: Date.now() / 1000 - 2, reason: "score 3.5" }] }) });
    const d = w.document, hero = d.getElementById("agent-hero"), s1 = d.getElementById("ag-s1"), s2 = d.getElementById("ag-s2");
    w.__run("setView('agent')"); await w.__tick();
    w.__run("session='chat-a'"); const turn = w.__run("streamJob('j1',null,'chat-a')"); await w.__tick();
    await w.__agentTest.pollBrain();
    jobs.j1 = poll({ status: "thinking…" }); await fire(w, 700);
    T.check("(setup) the line says Claude is thinking", s1.textContent === "Thinking with Claude" && hero.getAttribute("data-sig") === "deep", [s1.textContent, hero.getAttribute("data-sig")]);
    jobs.j1 = poll(DONE); await fire(w, 700); await turn; await w.__tick();
    T.check("the turn is over: the model's own state, at rest", hero.getAttribute("data-sig") === "idle" && s1.textContent === "Watching" && !/terminal|Claude/.test(s2.textContent), [hero.getAttribute("data-sig"), s1.textContent, s2.textContent]);
    await w.__agentTest.pollBrain();
    T.check("...and a later look at the bridge does not bring it back", hero.getAttribute("data-sig") === "idle" && s1.textContent === "Watching");
  });

  await scenario("a question Claude was asked too", async function () {
    const deep = { state: "thinking", reason: "score 3.5 (judgment cue)" };
    const jobs = { j1: poll({ text: "Local answer", deep: deep }) };
    let late = { deep: deep };
    const w = await boot(["aux_agent.js"], { "/api/chat/poll": jobRoute(jobs), "/api/claude/autoroute/job": () => late });
    const d = w.document, s1 = d.getElementById("ag-s1"), s2 = d.getElementById("ag-s2"), local = d.getElementById("ag-brain-l");
    w.__run("setView('agent')"); await w.__tick();
    w.__run("session='chat-a'"); const turn = w.__run("streamJob('j1',null,'chat-a')"); await w.__tick(); await fire(w, 700);
    T.check("both are said while both work", /and asking Claude$/.test(local.textContent), local.textContent);
    jobs.j1 = poll(Object.assign({}, DONE, { deep: deep })); await fire(w, 700); await turn; await w.__tick();
    T.check("the local reply is in, Claude is not: 'Thinking with Claude', without the router's score",
      s1.textContent === "Thinking with Claude" && !/score/.test(s2.textContent) && s2.textContent !== "", [s1.textContent, s2.textContent]);
    late = { gone: true }; await fire(w, 1000);
    T.check("Claude's job is gone: the line does not wait for it", s1.textContent === "Watching" && d.getElementById("agent-hero").getAttribute("data-sig") === "idle", s1.textContent);
  });

  await scenario("two conversations", async function () {
    const jobs = { j1: poll({ status: "using terminal" }), j2: poll({ text: "Working on it" }) };
    const w = await boot(["aux_agent.js"], { "/api/chat/poll": jobRoute(jobs) });
    const d = w.document, lines = () => Array.from(d.querySelectorAll("#msgs .turn-now .tn-l")).map((e) => e.textContent).join("|");
    w.__run("setView('agent')"); await w.__tick();
    w.__run("session='chat-b'"); w.__run("streamJob('j1',null,'chat-a')"); await w.__tick(); await fire(w, 700);
    T.check("a tool in chat A draws no line in chat B", lines() === "", lines());
    w.__run("streamJob('j2',null,'chat-b')"); await w.__tick(); await fire(w, 700); await fire(w, 700);
    T.check("...nor while B has its own turn, which has its own", lines() === "Writing", lines());
    w.__run("session='chat-a'"); await fire(w, 700); await fire(w, 700); await fire(w, 700);
    T.check("in A there is one line, not one per poll", lines() === "Running a command", lines());
    jobs.j2 = poll({ status: "using web_search" }); await fire(w, 700);
    T.check("...and B's tool does not end or join it", lines() === "Running a command" && !d.querySelector("#msgs .ts"), lines());
    T.check("the line says where the approval is when it is not here", await (async function () {
      jobs.j2 = poll({ state: "approval", status: "using web_search", approval: AP }); await fire(w, 700);
      return d.getElementById("ag-s1").textContent === "Waiting for approval" && d.getElementById("ag-s2").textContent === "in another conversation";
    })(), [d.getElementById("ag-s1").textContent, d.getElementById("ag-s2").textContent]);
    jobs.j1 = poll(DONE); jobs.j2 = poll(DONE); await fire(w, 700);
  });

  await scenario("coming back to Agent", async function () {
    const w = await boot(["aux_agent.js"], {});
    const d = w.document, m = d.getElementById("msgs");
    w.__run("session='chat-a'"); w.__run("setView('agent')"); await w.__tick();
    // a browser resets a scroller that is moved in the document
    const stream = d.getElementById("agent-stream"), put = stream.appendChild;
    stream.appendChild = function (n) { const r = put.call(stream, n); m.scrollTop = 0; return r; };
    m.__scrollHeight = 5000; m.getBoundingClientRect = () => ({ top: 100, bottom: 700, left: 0, right: 700, width: 700, height: 600 });
    m.__rect = { left: 0, top: 100, width: 700, height: 600 };
    m.scrollTop = 1234; w.__run("setView('hub')"); w.__run("setView('agent')");
    T.check("the reader is where they were", m.scrollTop === 1234, m.scrollTop);
    m.scrollTop = 5000; w.__run("setView('hub')"); m.__scrollHeight = 5600; w.__run("setView('agent')");
    T.check("who was at the end is at the end, what came meanwhile included", m.scrollTop === 5600, m.scrollTop);
    m.scrollTop = 1234; w.__run("setView('hub')");
    const ap = d.createElement("div"); ap.className = "approval"; m.appendChild(ap);
    ap.getBoundingClientRect = () => ({ top: 4900 - m.scrollTop, bottom: 5200 - m.scrollTop, left: 0, right: 700, width: 700, height: 300 });
    w.__run("setView('agent')");
    const r = ap.getBoundingClientRect();
    T.check("a waiting approval is on screen, whatever was read before", r.bottom <= 700 && r.top >= 100, [m.scrollTop, r]);
  });

  await scenario("waking the model", async function () {
    const jobs = { j1: poll({ status: "Waking the model from sleep — about 30s…" }) };
    const w = await boot(["aux_agent.js"], { "/api/chat/poll": jobRoute(jobs) });
    const d = w.document;
    w.__run("setView('agent')"); await w.__tick(); w.__run("agentIdle=true");
    w.__run("session='chat-a'"); w.__run("streamJob('j1',null,'chat-a')"); await w.__tick(); await fire(w, 700); w.__agentTest.refreshIdle();
    const says = [d.getElementById("ag-s1").textContent, d.getElementById("ag-s2").textContent, d.getElementById("ag-brain-l").textContent, (d.getElementById("ag-ai-note") || {}).textContent || ""];
    T.check("one account of it: Starting, loading the model", says[0] === "Starting" && says[1] === "Loading the model" && says[2] === "Local model" && says[3] === "", says);
    jobs.j1 = poll(DONE); await fire(w, 700);
  });

  await scenario("the rail in a page area with no room beside the chat", async function () {
    const w = await boot(["aux_agent.js"], {}, { width: 1200, height: 800 });
    const d = w.document, rail = d.getElementById("agent-rail"), btn = d.getElementById("ag-railbtn"), env = { page: 928 };
    d.querySelector(".stage").getBoundingClientRect = () => ({ top: 0, bottom: 800, left: 0, right: 928, width: 928, height: 800 });
    w.__run("setView('agent')"); await w.__tick();
    T.check("one button for it, named, there whether the rail has room beside the chat or not",
      btn.getAttribute("aria-label") === "Activity and undo" && btn.getAttribute("aria-controls") === "agent-rail" && css(w, btn, "display", env) !== "none" && css(w, btn, "display", { page: 1168 }) !== "none", [css(w, btn, "display", env), css(w, btn, "display", { page: 1168 })]);
    T.check("(setup) the rail is not on screen", css(w, rail, "display", env) === "none", css(w, rail, "display", env));
    btn.focus(); btn.click(); await w.__tick();
    T.check("the button opens the same rail, with the recorder in it", rail.classList.contains("open") && css(w, rail, "display", env) !== "none" && btn.getAttribute("aria-expanded") === "true" && d.querySelectorAll("#agent-rail").length === 1);
    T.check("...and the keyboard is in it", rail.contains(d.activeElement), d.activeElement && d.activeElement.id);
    w.__key(d.activeElement, "Escape"); await w.__tick();
    T.check("Escape closes it and hands the focus back", !rail.classList.contains("open") && d.activeElement === btn && btn.getAttribute("aria-expanded") === "false", d.activeElement && d.activeElement.id);
    btn.click(); btn.click();
    T.check("...as its button does", !rail.classList.contains("open") && d.activeElement === btn);
    btn.click(); w.__run("setView('hub')");
    T.check("leaving the page closes it", !rail.classList.contains("open"));
  });

  await scenario("Flight Recorder rows from the keyboard", async function () {
    const now = Date.now() / 1000;
    const act = (id, o) => Object.assign({ id: id, ts: now - id, day: "Today", time: "4:0" + id + " PM", tool: "write_file", kind: "write", target: "/Users/me/notes" + id + ".txt", status: "done", reversible: "yes", source: "hub" }, o);
    let acts = [act(1), act(2, { tool: "patch" })];
    const w = await boot(["aux_agent.js", "aux_recorder.js"], { "/api/recorder": (u) => /[?&]id=/.test(u) ? { id: 1, summary: "wrote it", args: {} } : { recorder_ok: true, actions: acts } });
    const d = w.document;
    w.__run("setView('agent')"); d.getElementById("ag-railbtn").click(); await w.__tick(); await w.loadRecorder(); await w.__tick();
    const row = (id) => d.querySelector('#rec-list .rec-row[data-id="' + id + '"]'), name = (id) => row(id).querySelector(".rec-tool");
    const panes = () => d.querySelectorAll("#rec-list .rec-detail").length;
    const n = name(1);
    T.check("the name is a control: a role, a Tab stop, a closed state, a label with the file",
      n.getAttribute("role") === "button" && n.getAttribute("tabindex") === "0" && n.getAttribute("aria-expanded") === "false" && n.getAttribute("aria-label") === "write_file /Users/me/notes1.txt", n.outerHTML);
    T.check("...and Undo is outside it", !!row(1).querySelector(".rec-undo") && !n.querySelector(".rec-undo"));
    n.focus(); w.__key(n, "Enter"); await w.__tick();
    T.check("Enter opens the detail and says so", panes() === 1 && name(1).getAttribute("aria-expanded") === "true" && name(2).getAttribute("aria-expanded") === "false");
    w.__key(n, "Enter", { repeat: true }); await w.__tick();
    T.check("a held key does not flip it", panes() === 1);
    acts = [act(3, { tool: "read_file", kind: "read", reversible: "no" }), act(1), act(2, { tool: "patch" })]; await w.loadRecorder(); await w.__tick();
    T.check("a poll that rebuilds the list keeps the focus on the name and the row open",
      d.activeElement === name(1) && panes() === 1 && name(1).getAttribute("aria-expanded") === "true", d.activeElement && d.activeElement.outerHTML);
    name(2).focus(); w.__key(name(2), " "); await w.__tick();
    T.check("Space on another row moves the one open pane", panes() === 1 && name(2).getAttribute("aria-expanded") === "true" && name(1).getAttribute("aria-expanded") === "false");
    w.__key(name(2), " "); await w.__tick();
    T.check("...and closes it", panes() === 0 && name(2).getAttribute("aria-expanded") === "false");
    row(1).click(); await w.__tick();
    T.check("a click on the row still opens it once", panes() === 1 && name(1).getAttribute("aria-expanded") === "true");
    T.check("the kind icons are line icons: no faint fill under the stroke", [...d.querySelectorAll("#rec-list .rec-ic svg")].length > 0 && !/opacity="\.1/.test(d.getElementById("rec-list").innerHTML));
  });

  await scenario("the clipboard sheet", async function () {
    const w = await boot(["aux_clip.js"], { "/api/clip/actions": { ok: true, order: ["summarize", "rewrite"], actions: { summarize: { label: "Summarize", opts: [] }, rewrite: { label: "Rewrite", opts: [] } }, defaults: {} } });
    const d = w.document, open = async (text) => { w.navigator.clipboard = { readText: async () => text, writeText: async () => {} }; w.hermesClip.open(); await w.__tick(); await w.__tick(); };
    const launch = d.getElementById("clip-launch"); launch.focus();
    await open("some text to work on");
    const sheet = d.getElementById("clip-sheet");
    const dis = [...sheet.querySelectorAll(".row button")].filter((b) => b.disabled);
    T.check("(setup) Copy and Re-run wait for a result", dis.length >= 2, dis.length);
    T.check("disabled is a quiet colour at full strength, never a second fade", dis.every((b) => css(w, b, "opacity") === "1" && css(w, b, "color") === "var(--faint)"), dis.map((b) => [b.textContent, css(w, b, "opacity"), css(w, b, "color")]));
    T.check("it is a named modal dialog", sheet.getAttribute("role") === "dialog" && sheet.getAttribute("aria-modal") === "true" && sheet.getAttribute("aria-label") === "Clipboard Actions");
    T.check("the focus is on Run when there is text", d.activeElement === sheet.querySelector(".go"), d.activeElement && d.activeElement.outerHTML);
    let out = 0, seen = [];
    for (let i = 0; i < 14; i++) { w.__key(d.activeElement, "Tab"); if (!sheet.contains(d.activeElement)) out++; if (seen.indexOf(d.activeElement) < 0) seen.push(d.activeElement); }
    for (let i = 0; i < 14; i++) { w.__key(d.activeElement, "Tab", { shiftKey: true }); if (!sheet.contains(d.activeElement)) out++; }
    T.check("Tab and Shift+Tab go round inside it", out === 0 && seen.length >= 4 && seen.every((x) => !x.disabled), [out, seen.length]);
    const chips = [...sheet.querySelectorAll(".chips button")]; chips[1].focus(); chips[1].click();
    T.check("the picked action says it is picked and keeps the focus", chips[1].getAttribute("aria-pressed") === "true" && chips[0].getAttribute("aria-pressed") === "false" && d.activeElement === chips[1]);
    w.__key(d.activeElement, "Escape"); await w.__tick();
    T.check("Escape hands the focus back to what opened it", !d.getElementById("clip-sheet") && d.activeElement === launch, d.activeElement && d.activeElement.id);
    await open("");
    T.check("with nothing to read, the paste box has the focus", d.activeElement === d.querySelector("#clip-sheet textarea.paste"));
    w.hermesClip.close();
    T.check("no page error", !w.__errors.length, w.__errors.map(String));
  });
  T.done();
})();
