// Reaudit 2026-12-21, key "qa-onb" — Quick Ask and first-run setup.
//
//   secondary-2 (major): Quick Ask said "Model paused — its memory is free
//     again" whatever /api/agent/pause answered. The server really refuses
//     ("bootout failed…"), and about 19 GB then stays held behind that line.
//     Wake and resume claimed "waking" for two minutes the same way.
//   secondary-5 (major): first-run setup drew its error line after the step's
//     body, thousands of pixels under the fold; the owner saw only a disabled
//     Continue.
//   secondary-6 / -7 / -11, code-modules-1, elements-11, and the shared state
//   words (awake, asleep, paused, starting, offline; an approval beats all).
//
// Drives the REAL aux_quickask.js (popover role) and aux_onboarding.js.
"use strict";
const fs = require("fs"), path = require("path");
const { createWindow, computedValue, harness } = require("./_a11y_dom.js");
const T = harness("reaudit qa-onb");
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const read = (f) => fs.readFileSync(path.join(REPO, "dashboard", f), "utf8");
const QA = read("aux_quickask.js"), ONB = read("aux_onboarding.js");
const words = (el) => el.textContent.replace(/\s+/g, " ").trim();

// ---- the popover ----------------------------------------------------------
async function popover(st, routes) {
  const w = createWindow({ html: '<!doctype html><html><head></head><body><div id="qa"></div></body></html>', width: 380, height: 460 });
  const P = { w: w, posts: [] };
  const post = (name) => function (u, init) { P.posts.push([name, JSON.parse(init.body)]); return routes[name]; };
  w.__HERMES_QUICKASK__ = true;
  w.hermesMd = { render: (s) => "<p>" + String(s).replace(/</g, "&lt;") + "</p>" };
  w.__routes = {
    "/api/health": () => st.dead ? { __reject: "down" } : { ok: true, model_online: !!st.online },
    "/api/models": () => st.dead ? { __reject: "down" } : Object.assign({ active: "org/M", models: [{ id: "org/M", label: "Test 9B" }] }, st.models || {}),
    "/api/claude/escalate": { enabled: false },
    "/api/update/check": st.update || { update_available: false },
    "/api/history": { messages: st.history || [] },
    "/api/clip/actions": { ok: false }
  };
  Object.keys(routes || {}).forEach(function (k) {
    w.__routes[k] = typeof routes[k] === "function" ? routes[k] : post(k);
  });
  w.__run(QA, "aux_quickask.js"); await w.__tick(20);
  P.q = (s) => w.document.querySelector(s);
  P.strip = () => words(P.q(".qa-model"));
  P.dot = () => P.q(".qa-dot").className;
  P.thread = () => words(P.q("#qa-th"));
  P.click = async function (el) { w.__click(el); await w.__tick(20); };
  // the refresh that follows an action (a one-shot timer under a second)
  P.settle = async function () {
    w.__timers.filter((t) => t.ms <= 900 && t.ms > 80).slice().forEach(function (t) { w.clearTimeout(t.id); t.fn(); });
    await w.__tick(20);
  };
  P.type = async function (text) {
    const i = P.q("#qa-in"); i.value = text; i.dispatchEvent(new w.Event("input", { bubbles: true })); await w.__tick(4);
  };
  P.v = (el, prop) => { const r = computedValue(w, el, prop, null, { width: 380 }); return r ? r.value : "(unset)"; };
  return P;
}

async function quickAsk() {
  const FAIL = { ok: false, error: "bootout failed: rc=5, server still responding" };
  let P = await popover({ online: true }, { "/api/agent/pause": FAIL });
  T.check("awake: the strip says so", /· awake$/.test(P.strip()) && P.dot().trim() === "qa-dot", [P.strip(), P.dot()]);
  await P.click(P.q(".qa-model"));
  T.check("a refused pause is never reported as paused", !/memory is free|Model paused/.test(P.thread()), P.thread());
  T.check("...it says it could not be paused, and why",
    /The model could not be paused: bootout failed: rc=5, server still responding\./.test(P.thread()), P.thread());
  T.check("...as an alert, with no progress line left behind",
    P.q(".qa-line.err").getAttribute("role") === "alert" && P.w.document.querySelectorAll(".qa-dots").length === 0);
  await P.settle();
  T.check("...and the strip still says awake", /· awake$/.test(P.strip()), P.strip());

  P = await popover({ online: true }, { "/api/agent/pause": () => ({ __reject: "down" }) });
  await P.click(P.q(".qa-model"));
  T.check("no answer to a pause: said, not guessed", /could not be paused — the dashboard did not answer\./.test(P.thread()), P.thread());

  P = await popover({ online: true }, { "/api/agent/pause": { ok: false, error: "bootout failed: TimeoutExpired: Command '['launchctl']' timed out after 15 seconds" } });
  await P.click(P.q(".qa-model"));
  T.check("a raw exception is not shown", /could not be paused: bootout failed: timed out\./.test(P.thread()) && !/Expired|launchctl/.test(P.thread()), P.thread());

  let answer; const st = { online: true };
  P = await popover(st, { "/api/agent/pause": () => new Promise((r) => { answer = r; }) });
  await P.click(P.q(".qa-model"));
  T.check("while a pause is deciding nothing says paused yet", !/· paused/.test(P.strip()) && /pausing the model/.test(P.thread()), [P.strip(), P.thread()]);
  answer({ ok: true, paused: true }); st.online = false; st.models = { paused: true }; await P.w.__tick(20);
  T.check("a pause that worked is reported", /Model paused — its memory is free again/.test(P.thread()) && /· paused/.test(P.strip()) && /pause/.test(P.dot()), [P.strip(), P.thread()]);

  for (const c of [["asleep", { idle_suspended: true }, "/api/agent/wake", "woken"], ["paused", { paused: true }, "/api/agent/resume", "resumed"]]) {
    const routes = {}; routes[c[2]] = { ok: false, error: "launchctl would not start the model server" };
    P = await popover({ online: false, models: c[1] }, routes);
    T.check(c[0] + ": the strip says so", P.strip().indexOf("· " + c[0]) > 0, P.strip());
    await P.click(P.q(".qa-model")); await P.settle();
    T.check(c[0] + ": a refused start says it could not be " + c[3],
      new RegExp("could not be " + c[3] + ": launchctl would not start the model server\\.").test(P.thread()), P.thread());
    T.check(c[0] + ": ...and does not go on claiming it is starting", P.strip().indexOf("· " + c[0]) > 0, P.strip());
  }

  // the one set of state words
  P = await popover({ online: false, models: { starting: true } });
  T.check("starting: busy bead, one word", /· starting$/.test(P.strip()) && /work start/.test(P.dot()) &&
    P.q(".qa-model").title === "Loading the model", [P.strip(), P.dot(), P.q(".qa-model").title]);
  T.check("...the bead pulses", /qaPulse/.test(P.v(P.q(".qa-dot"), "animation")));
  P = await popover({ online: false });
  T.check("not online and not starting: offline, not loading", /· offline$/.test(P.strip()) && /off/.test(P.dot()) &&
    /^The model is not answering/.test(P.q(".qa-model").title), [P.strip(), P.q(".qa-model").title]);
  P = await popover({ dead: true });
  T.check("no dashboard: offline, and it names the dashboard", /· offline$/.test(P.strip()) && P.q(".qa-model").title === "The dashboard is not answering");

  // an approval beats everything
  const poll = { state: "approval", done: false, status: "running terminal", text: "Let me", approval: { command: "ls", approval_id: "A1" } };
  P = await popover({ online: true }, { "/api/chat": { ok: true, job: "J1" }, "/api/chat/poll": () => poll, "/api/chat/approve": { ok: true } });
  await P.type("list it"); await P.click(P.q("#qa-go"));
  T.check("an approval waiting: the strip names it, on a still warn bead",
    P.strip() === "Waiting for approval" && /wait/.test(P.dot()) && !/qaPulse/.test(P.v(P.q(".qa-dot"), "animation")), [P.strip(), P.dot()]);
  T.check("...and nothing says a command is running", /waiting for your approval/.test(P.thread()) && !/running terminal/.test(P.thread()) &&
    !P.q(".qa-b.stream"), P.thread());
  const no = P.w.document.querySelectorAll(".qa-appr .row button");
  await P.click(no[1]);
  T.check("once answered the strip goes back to the model", /· awake$/.test(P.strip()) && !/wait/.test(P.dot()), [P.strip(), P.dot()]);
  T.check("...the answer sent is unchanged", JSON.stringify(P.posts[P.posts.length - 1]) ===
    '["/api/chat/approve",{"job":"J1","choice":"deny","approval_id":"A1"}]', P.posts);
  // the sandbox computer's card is for the window only: the server says so, and the card stays
  const WINDOW = "Only the dashboard window can do this.";
  P = await popover({ online: true }, { "/api/chat": { ok: true, job: "J1" }, "/api/chat/poll": () => poll,
    "/api/chat/approve": { __status: 403, body: { ok: false, error: "owner_only", message: WINDOW } } });
  await P.type("look it up"); await P.click(P.q("#qa-go"));
  // Approve takes no press until it has been in view for half a second (t_approve_hold.py)
  await P.click(P.w.document.querySelector(".qa-appr .row button"));
  T.check("a press as the card appears sends nothing", !P.posts.some((x) => x[0] === "/api/chat/approve"), P.posts);
  for (let i = 0; i < 2; i++) {
    P.w.__timers.filter((t) => t.ms < 60).slice().forEach(function (t) { P.w.clearTimeout(t.id); t.fn(); });
    await P.w.__tick(4);
  }
  await new Promise((go) => setTimeout(go, 560));
  await P.click(P.w.document.querySelector(".qa-appr .row button"));
  T.check("a refused approval says the server's reason", P.thread().indexOf(WINDOW) > 0 && !/could not be recorded/.test(P.thread()), P.thread());
  T.check("...and the card can still be answered", P.w.document.querySelectorAll(".qa-appr .row button").length === 2 &&
    !P.w.document.querySelector(".qa-appr .row button").disabled);
  const held = P.w.document.createElement("div"); held.className = "qa-appr"; held.innerHTML = '<div class="row"><button class="ok" disabled></button><button disabled></button></div>';
  P.w.document.body.appendChild(held);
  const hb = held.querySelectorAll("button");
  T.check("a disabled approval button is drawn with colours, not faded",
    P.v(hb[0], "background") === "var(--chip)" && P.v(hb[1], "background") === "var(--field)" &&
    P.v(hb[0], "color") === "var(--faint)" && P.v(hb[0], "opacity") === "(unset)", [P.v(hb[0], "background"), P.v(hb[0], "color")]);

  // a refused message
  P = await popover({ online: true }, { "/api/chat": { ok: false, busy: true, busy_job: "X", reply: "A turn is already running." } });
  await P.type("Plan the week"); await P.click(P.q("#qa-go"));
  T.check("a refused message is back in the box and can be sent again",
    P.q("#qa-in").value === "Plan the week" && P.q("#qa-go").disabled === false, [P.q("#qa-in").value, P.q("#qa-go").disabled]);
  P = await popover({ online: false, models: { idle_suspended: true } }, { "/api/chat": { ok: false, reply: "Too little memory." } });
  await P.type("hello"); await P.click(P.q("#qa-go"));
  T.check("a refused send does not leave the strip claiming a start", /· asleep/.test(P.strip()), P.strip());

  // clear: two presses, and only when the server did it
  const HIST = [{ role: "user", text: "Stored question" }, { role: "bot", text: "Stored answer" }];
  for (const ok of [false, true]) {
    P = await popover({ online: true, history: HIST }, { "/api/sessions/delete": { ok: ok } });
    await P.click(P.q(".qa-more"));
    const row = () => Array.from(P.w.document.querySelectorAll(".qa-menu button")).filter((b) => /Clear/.test(b.textContent))[0];
    await P.click(row());
    T.check("clear: the first press only asks", P.posts.length === 0 && words(row()) === "Clear — press again", [P.posts, row() && words(row())]);
    await P.click(row());
    T.check("clear: the second press deletes", P.posts.length === 1 && P.posts[0][1].session === "menubar", P.posts);
    T.check(ok ? "clear: a done delete empties the popover" : "clear: a refused delete keeps the thread and says so",
      ok ? !/Stored/.test(P.thread()) : /Stored question/.test(P.thread()) && /Could not clear this conversation\./.test(P.thread()), P.thread());
  }

  P = await popover({ online: true, update: { update_available: true, latest: "v1.5.0" } });
  T.check("the update control says Update, the version is in its name", words(P.q(".qa-upd")) === "Update" &&
    /Version 1\.5\.0 is available/.test(P.q(".qa-upd").getAttribute("aria-label")), P.q(".qa-upd").outerHTML);
}

// ---- first-run setup ------------------------------------------------------
async function setup() {
  const w = createWindow({ html: '<!doctype html><html><head></head><body><div id="sec-overview"><div class="set-body"></div></div></body></html>' });
  let fail = true;
  const y = new Date().getFullYear();
  const at = new Date(y, 0, 7, 11, 47), old = new Date(y - 1, 8, 7, 0, 5);
  const REAL = { ok: true, done: true, done_at: at.getTime() / 1000, sysinfo: { ram_gb: 64 }, detect: {}, recommendation: {}, prefs: { briefings: false, news: false, prewarm: true } };
  w.__routes = {
    "/api/onboarding/state": (u) => /brief=1/.test(u) ? { ok: true, done: true, done_at: at.getTime() / 1000, brief: true }
      : fail ? { __status: 500, body: { ok: false } } : REAL,
    "/api/models": { models: [] }, "/api/claude/foryou": { enabled: false }
  };
  w.__run(ONB, "aux_onboarding.js"); await w.__tick(12);
  const ob = w.hermesOnboarding;
  await ob.open({ rerun: true }); await w.__tick(12);
  const sheet = w.document.getElementById("onb-sheet"), q = (s) => sheet.querySelector(s);
  const err = q(".onb-err");
  T.check("setup: the unread state is said", !err.hidden && /Could not read this Mac's setup state/.test(err.textContent));
  T.check("...outside the part that scrolls, right above the action row",
    !q(".onb-scroll").contains(err) && err.parentNode === sheet && err.nextElementSibling === q(".onb-foot"), err.parentNode && err.parentNode.className);
  T.check("...and it is an alert", err.getAttribute("role") === "alert");
  w.__click(q('.onb-foot [data-act="retry"]')); await w.__tick(12);
  T.check("...a Retry that fails (it rebuilds the action row) keeps it", q(".onb-err") === err && !err.hidden && /Press Retry/.test(err.textContent));
  fail = false;
  w.__click(q('.onb-foot [data-act="retry"]')); await w.__tick(12);
  T.check("...and one that works clears it", q(".onb-err").hidden === true);

  ob.go(ob.steps().indexOf("prefs")); await w.__tick(4);
  const val = (el, prop, ps) => { const r = computedValue(w, el, prop, ps, { dark: true }); return r ? r.value : ""; };
  const inputs = Array.from(sheet.querySelectorAll(".onb-sw input"));
  const off = inputs.filter((i) => !i.checked)[0], on = inputs.filter((i) => i.checked)[0];
  const knob = (i) => val(i.parentNode.querySelector(".onb-sw-t"), "background", "::after");
  T.check("setup: an off switch has the app's off knob, not the near-black one",
    !!off && /var\(--ink[^)]*\) 72%/.test(knob(off)), off && knob(off));
  T.check("...an on switch keeps the ink that is legible on the accent", !!on && /--iris-ink/.test(knob(on)), on && knob(on));

  const card = () => ob.cardHTML().replace(/<style[\s\S]*?<\/style>/, "");
  T.check("setup row: the date names the month", / · last run Jan 7, 11:47 AM</.test(card()), card().slice(-420));
  ob.state.data.done_at = old.getTime() / 1000;
  T.check("...with the year when it is not this one", card().indexOf("last run Sep 7, " + (y - 1) + ", 12:05 AM") > 0, card().slice(-420));
}

quickAsk().then(setup).catch(function (e) { T.check("ran to the end", false, String(e && e.stack || e)); }).then(function () { T.done(); });
