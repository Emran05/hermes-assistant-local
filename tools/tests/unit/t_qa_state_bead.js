// Quick Ask's state bead and its [data-turn] pulse (2026-12-21).
//
// The bead (.qa-dot inside the strip's .qa-model button) is the app's model
// state signature. It may pulse ONLY while a local chat turn really runs:
// syncGo() sets [data-turn] on .qa-model while POP.busy && POP.job, and the
// CSS pulse rule never paints over the asleep, paused or offline drawings.
// Ask Claude and a clipboard action make the popover busy WITHOUT a chat job,
// so they must leave the bead still.
//
// Evals the REAL aux_quickask.js in its popover role on the small DOM in
// _k14b_dom.js with fetch mocked and timers run by hand — no dashboard, no
// model.
"use strict";
const fs = require("fs");
const path = require("path");
const D = require("./_k14b_dom.js");
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const SRC = fs.readFileSync(path.join(REPO, "dashboard", "aux_quickask.js"), "utf8");
let fails = [], checks = 0;
function check(name, cond, detail) {
  checks++;
  console.log((cond ? "  ok   " : "  FAIL ") + name + (cond ? "" : " " + JSON.stringify(detail === undefined ? "" : detail)));
  if (!cond) fails.push(name);
}
const flush = () => new Promise((r) => setImmediate(r));
async function settle(n) { for (let i = 0; i < (n || 12); i++) await flush(); }

const CATALOG = { ok: true, order: ["rewrite"], actions: { rewrite: { label: "Rewrite", opts: [] } }, defaults: {} };

// one popover; `hold` names the routes whose answer waits for release(url)
async function boot() {
  const env = D.makeEnv();
  const gates = {};
  const S = { poll: 0, pollDone: false };
  const hold = function (u) { return new Promise(function (r) { gates[u] = r; }); };
  D.install(env, {
    __HERMES_QUICKASK__: true,
    navigator: { clipboard: { readText: async () => "Some copied text." } },
    webkit: undefined,
    fetch: async function (url, opts) {
      const u = String(url).split("?")[0];
      let body = {};
      if (u === "/api/clip/actions") body = CATALOG;
      else if (u === "/api/claude/escalate") body = { enabled: true };   // offers Ask Claude
      else if (u === "/api/chat") body = { ok: true, job: "QJ" };
      else if (u === "/api/chat/poll") {
        S.poll++;
        body = S.pollDone ? { state: "done", done: true, text: "Hi", reply: "Hi" }
          : { state: "running", done: false, text: "H", can_stop: true };
      } else if (u === "/api/claude/think") body = await hold(u);
      else if (u === "/api/clip/transform") body = await hold(u);
      return { status: 200, ok: true, json: async () => body };
    }
  });
  // eslint-disable-next-line no-eval
  (0, eval)(SRC);
  await settle();
  const model = document.querySelector(".qa-model");
  return {
    env: env, S: S, model: model,
    dot: model && model.querySelector(".qa-dot"),
    turn: function () { return !!(model && model.hasAttribute("data-turn")); },
    pending: function (u) { return typeof gates[u] === "function"; },
    release: function (u, v) { if (gates[u]) { gates[u](v); delete gates[u]; } },
    chip: function (re) { return document.querySelectorAll("button.qa-chip").find((b) => re.test(b.textContent.trim())); }
  };
}

// the pulse rule's selector, read from the popover's own stylesheet
function pulseSelectors() {
  const css = Array.prototype.map.call(document.querySelectorAll("style"), (s) => s.textContent).join("\n");
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g; let m;
  while ((m = re.exec(css))) if (/animation\s*:[^;]*qaPulse/.test(m[2])) out.push(m[1].trim());
  return out;
}

(async function () {
  console.log("\n1. a local chat turn pulses the bead, and only while it runs");
  let P = await boot();
  check("the strip has its model button and bead", !!P.model && !!P.dot);
  check("at rest the bead is still (no [data-turn])", !P.turn());
  document.getElementById("qa-in").value = "hello";
  document.getElementById("qa-go").click();
  await settle();
  check("the chat turn started (a job, polled)", P.S.poll >= 1, P.S);
  check("busy + a chat job sets [data-turn]", P.turn());
  P.S.pollDone = true;
  P.env.tick(); await settle();
  check("the turn ended (polled to done)", P.S.poll >= 2, P.S);
  check("when the turn ends [data-turn] is removed", !P.turn());

  console.log("\n2. Ask Claude (busy, no chat job) leaves the bead still");
  P = await boot();
  document.getElementById("qa-in").value = "why";
  const ask = P.chip(/^ask claude$/i);
  check("the Ask Claude action is in the row", !!ask);
  if (ask) {
    ask.click(); await settle();
    check("Claude is thinking (its request is still open)", P.pending("/api/claude/think"));
    check("while Claude thinks the bead does not pulse", !P.turn());
    P.release("/api/claude/think", { ok: true, text: "Because." }); await settle();
    check("...nor after", !P.turn());
  }

  console.log("\n3. a clipboard action (busy, no chat job) leaves the bead still");
  P = await boot();
  const rw = P.chip(/^rewrite$/i);
  check("the Rewrite clipboard action is in the row", !!rw);
  if (rw) {
    rw.click(); await settle();
    check("the transform is running (its request is still open)", P.pending("/api/clip/transform"));
    check("while the transform runs the bead does not pulse", !P.turn());
    P.release("/api/clip/transform", { ok: true, result: "Rewritten" }); await settle();
    check("...nor after", !P.turn());
  }

  console.log("\n4. the pulse never paints over asleep, paused or offline");
  P = await boot();
  const sels = pulseSelectors();
  check("exactly one rule runs qaPulse", sels.length === 1, sels);
  const sel = sels[0] || "";
  check("...and it needs [data-turn] on .qa-model", /\.qa-model\[data-turn\]/.test(sel), sel);
  P.model.setAttribute("data-turn", "");
  const draw = function (cls) { P.dot.className = "qa-dot" + (cls ? " " + cls : ""); return P.dot.matches(sel); };
  check("a running turn pulses the awake bead", draw("") === true);
  check("...and the working bead", draw("work") === true);
  ["sleep", "pause", "off"].forEach(function (c) {
    check("it does not apply to the ." + c + " bead", draw(c) === false);
  });
  P.model.removeAttribute("data-turn");
  check("without [data-turn] nothing pulses", draw("") === false && draw("work") === false);

  console.log("\nTESTS " + (checks - fails.length) + " passed " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(function (e) { console.log("  FAIL threw " + (e && e.stack || e)); console.log("\nTESTS " + (checks - fails.length) + " passed " + (fails.length + 1) + " failed"); process.exit(1); });
