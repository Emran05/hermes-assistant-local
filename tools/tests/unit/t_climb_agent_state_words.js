// t_climb_agent_state_words.js — design climb (2026-11-12): the model's
// state is said ONE way everywhere.
//
// Real index.html + aux_agent.js / aux_settings_shell.js in the mini DOM,
// /api/models answering each state:
//   awake  -> Agent view "Watching"; model row "Awake"
//   asleep -> "Asleep" / "it wakes on your next message"; the Local AI dashes
//             give way to one line about the figures, never about the state
//   paused -> "Paused"; the Settings control is "Resume agent"
// The Settings Pause row sits right above the model row, which names the state:
// it is the control only, and adds no second wording of the state.
// Round 3: an "On watch — …" ticker fact no longer restates the state while
// asleep or paused (the banner right above names it): it becomes the bare
// fact, "Nothing needs you right now" — never "On watch", never the state.
// The Pause control stays a Pause control (title "Pause agent") while asleep.
// 2026-12-21: a fourth state, offline — the model server is down although
// nothing paused it or put it to sleep (the header pill draws `pdot off`
// through index.html's own setModel(false)). The Agent view and the model row
// say "Offline", never "Watching" / "Awake"; once the pill is back on, both
// say awake again.
"use strict";
const { bootDashboard, harness } = require("./_a11y_dom.js");
const T = harness();

async function scenario(name, fn) {
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}
function models(over) {
  const m = require("./_a11y_dom.js").DEFAULT_MODELS;
  return Object.assign(JSON.parse(JSON.stringify(m)), over);
}
async function settle(w, n) { for (let i = 0; i < (n || 6); i++) await w.__tick(); }

async function agentCase(label, over, want, pill) {
  const w = await bootDashboard({ aux: ["aux_agent.js"], routes: { "/api/models": models(over) } });
  const d = w.document;
  w.__run("loadModels()"); await settle(w);
  // the header pill's own decision (index.html setModel), as the hub drives it
  if (pill) { pill.forEach(function (on) { w.__run("setModel(" + on + ")"); }); await settle(w, 2); }
  // index.html's renderAIInfo with no metrics: both figures are "—"
  w.__run("renderAIInfo()"); await settle(w);
  w.__run("window.__agentTest.refreshIdle()"); await settle(w, 2);
  const s1 = d.getElementById("ag-s1").textContent, s2 = d.getElementById("ag-s2").textContent;
  const note = d.getElementById("ag-ai-note");
  const tk = d.getElementById("agent-ticker");
  T.check(label + ": the Agent view says '" + want.s1 + "'", s1 === want.s1, s1);
  T.check(label + ": ...with a detail that matches", want.s2.test(s2), s2);
  T.check(label + ": the ticker carries the state for its dot", tk && tk.getAttribute("data-model") === want.st, tk && tk.getAttribute("data-model"));
  const hero = d.getElementById("agent-hero");
  T.check(label + ": the presence-line bead carries the state", hero && hero.getAttribute("data-model") === want.st, hero && hero.getAttribute("data-model"));
  T.check(label + ": the model row says '" + want.row + "'", d.getElementById("p-model-t").textContent === want.row, d.getElementById("p-model-t").textContent);
  T.check(label + ": Local AI has one line instead of bare dashes",
    note && /^No reply measured yet/.test(note.textContent) &&
    d.getElementById("ai-tps").parentNode.classList.contains("ag-nodata") &&
    d.getElementById("ai-ttft").parentNode.classList.contains("ag-nodata"),
    note && note.textContent);
  T.check(label + ": ...and does not repeat the state", !/awake|asleep|paused|offline|not answering/i.test(d.getElementById("agent-side").textContent), d.getElementById("cs-ai").textContent);
  T.check(label + ": an 'On watch' ticker fact follows the state",
    w.__agentTest.stateFact("On watch — nothing needs you right now") === want.fact,
    w.__agentTest.stateFact("On watch — nothing needs you right now"));
  T.check(label + ": no page error", w.__errors.length === 0, w.__errors.map(String));
}

async function killCase(label, over, want, pill) {
  const w = await bootDashboard({ aux: ["aux_settings_shell.js"], routes: { "/api/models": models(over) } });
  const d = w.document;
  w.__run("loadModels()"); await settle(w);
  if (pill) { pill.forEach(function (on) { w.__run("setModel(" + on + ")"); }); await settle(w, 2); }
  w.__run("setView('mind')"); await settle(w, 10);
  const ttl = d.getElementById("set-killttl"), cap = d.getElementById("set-killcap"), k = d.getElementById("set-kill");
  T.check(label + ": the power row title is '" + want.ttl + "'", ttl && ttl.textContent === want.ttl, ttl && ttl.textContent);
  T.check(label + ": ...the model row under it says " + want.st, d.getElementById("p-model-t").textContent === want.st, d.getElementById("p-model-t").textContent);
  T.check(label + ": ...and the row does not say it again", cap && cap.textContent === "" && !k.querySelector(".pdot,[class*=dot]"), cap && cap.textContent);
  T.check(label + ": ...drawn as " + (want.paused ? "paused" : "not paused"), k && k.classList.contains("paused") === !!want.paused, k && k.className);
  T.check(label + ": no page error", w.__errors.length === 0, w.__errors.map(String));
}

(async function () {
  console.log("\n1. Agent view and Local AI");
  await scenario("awake", function () {
    return agentCase("awake", {}, { s1: "Watching", s2: /./, st: "awake",
      row: "Awake", fact: "On watch — nothing needs you right now" });
  });
  await scenario("asleep", function () {
    return agentCase("asleep", { idle_suspended: true }, { s1: "Asleep", s2: /wakes on your next message/,
      st: "asleep", row: "Asleep", fact: "Nothing needs you right now" });
  });
  await scenario("paused", function () {
    return agentCase("paused", { paused: true }, { s1: "Paused", s2: /paused/, st: "paused",
      row: "Paused", fact: "Nothing needs you right now" });
  });

  await scenario("offline", function () {
    return agentCase("offline", {}, { s1: "Offline", s2: /^The model is not answering$/, st: "offline",
      row: "Offline", fact: "Nothing needs you right now" }, [false]);
  });
  await scenario("offline, then back", function () {
    return agentCase("back online", {}, { s1: "Watching", s2: /./, st: "awake",
      row: "Awake", fact: "On watch — nothing needs you right now" }, [false, true]);
  });
  await scenario("asleep with the server down", function () {
    // the asleep marker wins: a sleeping model is down on purpose, not offline
    return agentCase("asleep + down", { idle_suspended: true }, { s1: "Asleep", s2: /wakes on your next message/,
      st: "asleep", row: "Asleep", fact: "Nothing needs you right now" }, [false]);
  });

  console.log("\n2. Settings power row");
  await scenario("kill awake", function () {
    return killCase("awake", {}, { ttl: "Pause agent", st: "Awake" });
  });
  await scenario("kill asleep", function () {
    return killCase("asleep", { idle_suspended: true }, { ttl: "Pause agent", st: "Asleep" });
  });
  await scenario("kill paused", function () {
    return killCase("paused", { paused: true }, { ttl: "Resume agent", st: "Paused", paused: true });
  });
  await scenario("kill offline", function () {
    return killCase("offline", {}, { ttl: "Pause agent", st: "Offline" }, [false]);
  });
  await scenario("kill back online", function () {
    return killCase("back online", {}, { ttl: "Pause agent", st: "Awake" }, [false, true]);
  });
  await scenario("kill paused, server down", function () {
    return killCase("paused + down", { paused: true }, { ttl: "Resume agent", st: "Paused", paused: true }, [false]);
  });
  T.done();
})();
