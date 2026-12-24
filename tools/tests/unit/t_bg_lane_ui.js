// Settings › Models: the Background jobs line (aux_advisor.js, 2026-12-23).
//
//   * what it says for each state, and what a model needs beside the assistant
//     BEFORE it is chosen or started
//   * nothing is sent until a control is used; Start and Stop send one thing
//   * a model that is for background jobs (Muse) is set for them by its [Use],
//     never made the assistant; the model menu's switch says what it is for
//
// The REAL index.html, expand.js and aux_*.js on the small DOM.
"use strict";
const path = require("path");
const { bootDashboard, harness } = require("./_a11y_dom.js");
const T = harness("background jobs");
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const settle = async (w, n) => { for (let i = 0; i < (n || 12); i++) await w.__tick(); };
const words = (n) => String(n ? n.textContent : "").replace(/[\s ]+/g, " ").trim();
const CAPS = { skills: { total: 1, categories: [], items: [] }, memory: { count: 0, facts: [] }, insights: { sessions: 1, tool_calls: 1, platforms: [], daily: [] } };
const EVIL = "<img src=x onerror=alert(1)>";
const FITS = { verdict: "fits", text: "Fits beside Main: together about 32 of the 48 GB models may use here." };
const TIGHT = { verdict: "tight", text: "Tight beside Main: together about 45 of the 48 GB models may use here." };
const NO = { verdict: "no", text: "Does not fit beside Main: together they need about 60 GB, and models may use 48 GB here." };
const m = (id, label, more) => Object.assign({ id, label, ram: 10, fit: "ok", downloaded: true, active: false, verified: true, uncensored: false }, more);
const ROWS = () => [m("a/main", "Main", { active: true }), m("a/nine", "Nine", { role: "background", as_lane: FITS }),
  m("a/muse", "Muse", { role: "background", lane_only: true, verified: false, as_lane: TIGHT }), m("a/other", "Other", { as_lane: FITS }),
  m("a/huge", "Huge " + EVIL, { role: "background", as_lane: NO }), m("a/away", "Away", { role: "background", downloaded: false, as_lane: FITS })];
const STATE = { ok: true, hw: { supported: true, ram_gb: 64, chip: {}, power: {}, gpu_budget: {} }, limits: { limit_gb: 48 }, formulas: {}, prefix: {}, models: {},
  answers: { uses: ["chat"], priority: "balanced", power: null, uncensored_ack: false, saved_at: 1 }, questions: { uses: [], priorities: [], powers: [] },
  current: { active: "a/main", background: null, plan: null }, result: { recommended: null, alternatives: [], wont: [], notes: [], relaxed: [], current: null, lane: {} } };

async function open(bg, routes, rows) {
  const srv = { bg: Object.assign({ model: "a/nine", label: "Nine", online: false, state: "off", next: null }, bg) };
  const w = await bootDashboard({ repo: REPO, aux: ["aux_advisor.js", "aux_settings_shell.js"], before: (x) => { delete x.toast; },
    routes: Object.assign({ "/api/capabilities": CAPS, "/api/advisor/state": STATE,
      "/api/models": () => ({ models: rows || ROWS(), bg: srv.bg, mem: { machine_gb: 64 }, disk_free_gb: 300, disk_headroom_gb: 5 }),
      "/api/bg-lane": () => Object.assign({ ok: true }, srv.bg) }, routes) });
  await w.__run("loadModels()"); await settle(w);
  w.__run("setView('mind')"); await settle(w); w.settingsShow("sec-models"); await settle(w);
  const asked = []; w.confirm = (t) => { asked.push(t); return srv.yes !== false; };
  const card = () => w.document.getElementById("mind-extra-advisor"), lane = () => card().querySelector(".adv-jobs");
  return { w, srv, asked, card, lane, note: () => words(lane().querySelector(".adv-note")), word: () => words(lane().querySelector(".adv-st")),
    btn: () => lane().querySelector("button"), pick: () => lane().querySelector("select"), msg: () => words(card().querySelector('p[data-msg="use"]')),
    posts: (u) => w.__fetches.filter((f) => f.url === u && f.init && f.init.method === "POST").map((f) => JSON.parse(f.init.body)),
    row: (n) => Array.from(card().querySelectorAll(".adv-tr:not(.adv-th)")).find((r) => words(r.querySelector(".adv-nm-t")) === n),
    choose: async (v) => { const s = lane().querySelector("select"); s.value = v; s.dispatchEvent(new w.Event("change", { bubbles: true })); await settle(w, 20); } };
}
async function scenario(name, fn) {
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}

(async function main() {
  await scenario("off", async () => {
    const x = await open();
    T.check("one line under the table: off, what it needs, and that nothing but Start starts it", x.card().querySelectorAll(".adv-jobs").length === 1 && x.word() === "Off" &&
      x.note() === FITS.text + " Off until you press Start, also after a restart." && words(x.btn()) === "Start", [x.word(), x.note()]);
    T.check("the choice: the models for background jobs that are here; not the assistant, not one that is away",
      Array.from(x.pick().querySelectorAll("option")).map((o) => o.getAttribute("value")).join() === "a/nine,a/muse,a/huge", x.pick().innerHTML);
    const huge = x.pick().querySelectorAll("option")[2];
    T.check("one that does not fit says so there and cannot be chosen", /\(does not fit\)$/.test(words(huge)) && huge.hasAttribute("disabled"), words(huge));
    T.check("a label is text", !x.card().querySelector("img") && words(huge).indexOf(EVIL) > 0);
    T.check("both controls have a name", x.pick().getAttribute("aria-label") === "Model for background jobs" && x.btn().getAttribute("aria-label") === "Start the background model");
    T.check("drawing it sends nothing and asks the lane nothing", !x.w.__fetches.some((f) => (f.init && f.init.method === "POST") || /bg-lane/.test(f.url)));
    T.check("no page error", x.w.__errors.length === 0, x.w.__errors.map(String));
  });

  await scenario("start and stop", async () => {
    const x = await open({}, { "/api/bg-lane": (u, i) => { if (i && i.method === "POST") Object.assign(x.srv.bg, /start/.test(i.body) ? { state: "starting" } : { state: "off", online: false }); return Object.assign({ ok: true }, x.srv.bg); } });
    x.btn().focus(); x.w.__click(x.btn()); await settle(x.w, 20);
    T.check("Start sends one start", JSON.stringify(x.posts("/api/bg-lane")) === '[{"action":"start"}]', x.posts("/api/bg-lane"));
    T.check("...and it is loading, with Stop there and the focus on it", x.word() === "Starting…" && /30–60 s/.test(x.note()) && words(x.btn()) === "Stop" && x.w.document.activeElement === x.btn(), [x.word(), x.note()]);
    Object.assign(x.srv.bg, { state: "running", online: true });
    x.w.__flushTimers(1); await settle(x.w, 20);
    T.check("it is asked again until it runs", x.word() === "On" && /until you press Stop/.test(x.note()) && /Pausing the assistant does not stop it/.test(x.note()), [x.word(), x.note()]);
    const n = x.w.__fetches.filter((f) => /bg-lane/.test(f.url)).length;
    x.w.__flushTimers(1); await settle(x.w, 20);
    T.check("...and not after that", x.w.__fetches.filter((f) => /bg-lane/.test(f.url)).length === n);
    x.w.__click(x.btn()); await settle(x.w, 20);
    T.check("Stop sends one stop", x.posts("/api/bg-lane").length === 2 && x.posts("/api/bg-lane")[1].action === "stop" && x.word() === "Off", x.word());
  });

  await scenario("refused, failed, not possible", async () => {
    const x = await open({}, { "/api/bg-lane": () => ({ __status: 409, body: { ok: false, error: "The assistant holds 41 GB now." } }) });
    x.w.__click(x.btn()); await settle(x.w, 20);
    T.check("a refused start says why, on the page", /^Not started: The assistant holds 41 GB now/.test(x.msg()) && x.word() === "Off", x.msg());
    const f = await open({ state: "failed", error: "It stopped by itself. The log says why." });
    T.check("one that died says so and can be started again", f.word() === "Stopped" && f.note() === "It stopped by itself. The log says why." && !!f.lane().querySelector(".adv-note.bad") && words(f.btn()) === "Start");
    const h = await open({ model: "a/huge" });
    T.check("one that does not fit says so before the click, and Start is held", h.note() === NO.text && h.btn().getAttribute("aria-disabled") === "true", h.note());
    h.w.__click(h.btn()); await settle(h.w);
    T.check("...and sends nothing", h.posts("/api/bg-lane").length === 0);
    const a = await open({ model: "a/away" });
    T.check("one that is not here says so", /not on this Mac yet/.test(a.note()) && a.btn().getAttribute("aria-disabled") === "true", a.note());
    const o = await open({ state: undefined });
    T.check("an older dashboard: no line at all", !o.lane());
  });

  await scenario("the way out a refused start names", async () => {
    for (const [no_room, over, extra] of [[true, false, {}], [false, false, {}], [true, false, { idle_suspended: true }], [true, true, {}]]) {
      const x = await open({ no_room }, { "/api/models": () => Object.assign({ models: ROWS(), bg: { model: "a/muse", label: "Muse", online: false, state: "off", no_room }, ram_gb: 34, disk_free_gb: 300,
        mem: { machine_gb: 64, soft_gb: 50, over, override: false } }, extra) });
      const q = (s) => x.w.document.querySelectorAll("#model-menu " + s), want = no_room && !extra.idle_suspended;
      T.check("no room " + no_room + ", over " + over + (want ? ": Free memory now is in the model menu, once" : ": no such button") + (extra.idle_suspended ? " (asleep: nothing to free)" : ""),
        q("#mm-free").length === (want ? 1 : 0) && q(".mmmem.over").length === (over ? 1 : 0) && (!want || words(q("#mm-free")[0]) === "Free memory now"), words(q(".mmmem")[0]));
      if (want) { x.w.__click(q("#mm-free")[0]); await settle(x.w); T.check("...and it works", x.w.__fetches.filter((f) => f.url === "/api/model/mem_free").length === 1); }
    }
  });

  await scenario("choosing the model", async () => {
    const x = await open({}, { "/api/onboarding/apply": (u, i) => { x.srv.bg.model = JSON.parse(i.body).background; return { ok: true, applied: { background_lane: x.srv.bg.model } }; } });
    x.srv.yes = false; await x.choose("a/muse");
    T.check("it asks first, with what the two need together", x.asked.length === 1 && x.asked[0].indexOf("Use Muse for background jobs?") === 0 && x.asked[0].indexOf(TIGHT.text) > 0, x.asked);
    T.check("no: nothing is sent and the list shows what is set", x.posts("/api/onboarding/apply").length === 0 && x.pick().querySelector("option[selected]").getAttribute("value") === "a/nine");
    x.srv.yes = true; await x.choose("a/muse");
    T.check("yes: it is set for background jobs, nothing starts and the assistant stays", JSON.stringify(x.posts("/api/onboarding/apply")) === '[{"background":"a/muse"}]' &&
      x.posts("/api/bg-lane").length === 0 && x.posts("/api/models/switch").length === 0 && /^Tight beside Main/.test(x.note()), [x.posts("/api/onboarding/apply"), x.note()]);
    T.check("...and its row says Background", words(x.row("Muse").querySelector(".adv-do")) === "Background", words(x.row("Muse")));
  });

  await scenario("the row of a model for background jobs", async () => {
    const x = await open({}, { "/api/onboarding/apply": { ok: true, applied: { background_lane: "a/muse" } }, "/api/models/switch": { ok: true } });
    const b = x.row("Muse").querySelector("button");
    T.check("it says what it is for, in the row and at the button", words(x.row("Muse").querySelector(".adv-note")) === "For background jobs · Not yet tested with tools" && b.getAttribute("aria-label") === "Use Muse for background jobs", words(x.row("Muse")));
    x.w.__click(b); await settle(x.w, 20);
    T.check("its [Use] is that, never a switch", x.posts("/api/onboarding/apply").length === 1 && x.posts("/api/models/switch").length === 0 && /for background jobs\?/.test(x.asked[0]), x.asked);
    T.check("the others keep theirs", x.row("Other").querySelector("button").getAttribute("aria-label") === "Use Other" && x.row("Nine").querySelector("button").getAttribute("aria-label") === "Use Nine");
    const rows = ROWS(); rows[3].advice = { beside_lane: "The background model is running too." };
    const y = await open({}, {}, rows); y.srv.yes = false;
    const mi = (id) => Array.from(y.w.document.querySelectorAll("#model-menu .mmi")).find((r) => r.dataset.id === id);
    await y.w.onModelClick(mi("a/muse")); await y.w.onModelClick(mi("a/other")); await y.w.onModelClick(mi("a/nine"));
    T.check("the model menu's switch says first that it is here for background jobs", /^It is here for background jobs .*not as the assistant\.\n\nSwitch the agent to Muse\?/.test(y.asked[0]), y.asked);
    T.check("...or that the background model leaves no room; and nothing more for the rest", y.asked[1].indexOf("The background model is running too.\n\nSwitch") === 0 && y.asked[2].indexOf("Switch the agent to Nine?") === 0, y.asked.slice(1));
    T.check("the menu's own line says whether it is on", /off · start it in Settings › Models/.test(words(y.w.document.getElementById("mm-bg"))), words(y.w.document.getElementById("mm-bg")));
  });
  T.done();
})();
