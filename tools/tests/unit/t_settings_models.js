// Settings › Models (settings audit, 2026-12-21): Model advisor,
// Evals and Browse Hugging Face, plus the server words they show.
//
//   * Evals: a time being typed is not saved digit by digit and survives a
//     repaint; "Wake and run" when the server can wake the model; two switches
//     pressed quickly are both stored; a wake that failed is said beside the
//     button; captions; the lede says when no model is woken; the second click
//     of a double-click on "Run now" never wakes the model; a status read with
//     no answer ends nothing and brings no old reason back; the card is read
//     again, once, each time its panel is opened
//   * Browse Hugging Face: a refused add keeps its reason; an id typed by hand
//     is looked up once; "Most downloaded" is not overtaken by an older search;
//     a failed read is muted words and Retry
//   * Model advisor (the table's own rules are in t_models_table.js): "Add to model menu" only for what the menu lacks; one
//     figures line per alternative; a held button and its reason wrap together;
//     no empty line under "Use these answers"; one double-click, one action; a
//     failed read is the row every card draws
//   * server: where the drill is, what a model may use here, a failed wake
//
// The REAL index.html, aux_*.js and server.py; every request is answered by a
// route table.
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const { bootDashboard, harness } = require("./_a11y_dom.js");
const T = harness("settings models");
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const settle = async (w, n) => { for (let i = 0; i < (n || 8); i++) await w.__tick(); };
const DEAD = { __reject: "network down" };
const fail = (status, error, more) => ({ __status: status, body: Object.assign({ ok: false, error: error }, more) });
const CAPS = { skills: { total: 1, categories: [], items: [] }, memory: { count: 0, facts: [] }, insights: { sessions: 1, tool_calls: 1, platforms: [], daily: [] } };
const clone = (o) => JSON.parse(JSON.stringify(o));
const at = (w) => { const a = w.document.activeElement; return a ? a.outerHTML.slice(0, 90) : "none"; };
const posts = (w, url) => w.__fetches.filter((f) => f.url === url && f.init && f.init.method === "POST").map((f) => JSON.parse(f.init.body));
const gets = (w, re) => w.__fetches.filter((f) => re.test(f.url)).length;
async function scenario(name, fn) {
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}
async function open(aux, routes) {
  const w = await bootDashboard({ repo: REPO, aux: [aux, "aux_settings_shell.js"], before: (w) => { delete w.toast; }, routes: Object.assign({ "/api/capabilities": CAPS }, routes) });
  w.__run("setView('mind')"); await settle(w, 14); w.settingsShow("sec-models"); await settle(w, 14);
  return w;
}

// what the real server.py says
const PY = String.raw`
import contextlib, importlib.util, io, json, os, sys
REPO, DASH = sys.argv[1], os.path.join(sys.argv[1], "dashboard")
os.makedirs(os.path.join(os.environ["HOME"], ".hermes", "dashboard"), exist_ok=True)
sys.path.insert(0, DASH)
spec = importlib.util.spec_from_file_location("hsrv_setmodels", os.path.join(DASH, "server.py"))
srv = importlib.util.module_from_spec(spec); sys.modules["hsrv_setmodels"] = srv
with contextlib.redirect_stdout(io.StringIO()):
    spec.loader.exec_module(srv)
out = {}
M27, M9 = "mlx-community/Qwen3.8-27B-4bit", "mlx-community/Qwen3.5-9B-4bit"
hw = srv._adv_machine("Apple M5 Max", 64, gpu_cores=40, machine_name="MacBook Pro", disk_free_gb=412.0, macos="26.1")
def rank(downloaded):
    r = lambda answers=None, hw_=None, bust=False: (
        srv._adv_rank(hw, answers if answers is not None else srv._adv_answers_stored(), downloaded=set(downloaded), current=(M27, M9)),
        hw, {"measured": {}, "prefix": {}, "drills": {}, "bg_wanted": True, "downloaded": set(downloaded), "current": (M27, M9), "profile": None})
    srv._adv_rank_local = r
    class Ctx: query, body, raw_path, headers = {}, None, "", {}
    return srv._adv_state_route(Ctx())
out["advisor"] = rank({M27})
def big(gb):
    meta = {"id": "o/n", "sha": "a" * 40, "tags": ["mlx"], "library_name": "mlx", "pipeline_tag": "text-generation", "gated": False,
            "siblings": [{"rfilename": "config.json", "size": 10}, {"rfilename": "model.safetensors", "size": gb * 10 ** 9}]}
    env = {"vlm_types": {"qwen3_5"}, "lm_types": set(), "machine_gb": 64, "roster_ids": set(), "curated_ids": set()}
    return srv._hfx_derive("o/n", meta, {"model_type": "qwen3_5", "quantization": {"bits": 4}}, {}, "x", None, env)
out["huge"] = {"blocks": big(60)["blocks"], "fits": [srv._model_fit(n, 64) for n in (54, 55)]}
srv.model_online = lambda *a, **k: False
srv.agent_wake = lambda *a, **k: False
res = srv.evals_run(allow_wake=True)
class Ctx: query, body = {}, None
out["wake"] = {"run": res, "get": srv._ev_get(Ctx())}
sys.stdout.write(json.dumps(out, default=lambda o: sorted(o) if isinstance(o, set) else str(o)))
`;
function server() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "hermes-setmodels-"));
  const env = Object.assign({}, process.env, { HOME: home, HERMES_TESTS_OFFLINE: "1", PYTHONDONTWRITEBYTECODE: "1", PYTHONPATH: path.join(REPO, "tools", "tests", "lib") });
  delete env.NODE_OPTIONS;
  const r = cp.spawnSync("python3", ["-c", PY, REPO], { env, encoding: "utf8", maxBuffer: 1 << 26, timeout: 120000 });
  fs.rmSync(home, { recursive: true, force: true });
  if (r.status !== 0) throw new Error((r.stderr || "").slice(-900));
  return JSON.parse(r.stdout);
}

(async function main() {
  let SRV = null;
  await scenario("server", async () => {
    SRV = server();
    T.check("models-3: the drill is where its button is", /run the drill \(model menu › Details › Drill\)\./.test(JSON.stringify(SRV.advisor.result)) && !/Models › Evals/.test(JSON.stringify(SRV.advisor)),
      (JSON.stringify(SRV.advisor).match(/run the drill[^"]*/) || [])[0]);
    T.check("models-17: too big for this Mac names the most a model may use, not the Mac's size alone",
      SRV.huge.blocks.some((b) => b.indexOf("a model can use at most ~54 GB of this Mac's 64 GB") > 0) && SRV.huge.fits.join() === "tight,no", SRV.huge);
    T.check("models-2: a run whose wake failed leaves its reason for the card", SRV.wake.run.ok === false && SRV.wake.get.run_error === "the model did not come up", SRV.wake.get.run_error);
  });

  // ---- Evals -------------------------------------------------------------------
  const SET = { enabled: true, at_hour: 13, at_minute: 0, days: 1, require_ac: true, wake_if_ac: false };
  const EV = { ok: true, can_run: true, reason: "", wakeable: false, running: false, run_error: "", cases_total: 9, settings: SET, history: [],
    results: [{ case: "x", label: "X", passed: true, error: false, detail: "ok" }],
    last: { id: 1, ts: Date.now() / 1000 - 60, total: 9, passed: 9, errors: 0, trigger: "manual", median_latency_ms: 700 } };
  const evals = async (ev, more) => {
    const now = Object.assign({ ev: Object.assign({}, EV, ev) }, more);
    const w = await open("aux_evals.js", { "/api/evals": () => now.ev, "/api/evals/settings": (u, i) => now.save(JSON.parse(i.body)), "/api/evals/run": () => now.run || { ok: true, note: "started" } });
    // the schedule and the cases are behind the row's chevron
    w.__click(w.document.querySelector("#mind-extra-evals .set-chev")); await settle(w, 2);
    return { w, now, card: () => w.document.getElementById("mind-extra-evals"), q: (s) => w.document.getElementById("mind-extra-evals").querySelector(s) };
  };

  await scenario("evals: time", async () => {
    const { w, q, card } = await evals({}, { save: (p) => ({ ok: true, settings: Object.assign({}, SET, p) }) });
    const t = q('[data-k="time"]'), sent = () => posts(w, "/api/evals/settings");
    t.focus();
    for (const v of ["01:00", "", "07:00", "07:03"]) { t.value = v; t.dispatchEvent(new w.Event("change", { bubbles: true })); await settle(w, 3); }
    T.check("models-1: digits being typed are not saved", sent().length === 0 && t.value === "07:03", [sent(), t.value]);
    w.hermesEvals.paint(); await settle(w, 3);
    T.check("models-1: a repaint leaves the field being typed in alone", q('[data-k="time"]') === t && t.value === "07:03" && w.document.activeElement === t, [t.value, at(w)]);
    t.value = "07:30"; t.blur(); await settle(w);
    T.check("models-1: leaving the field saves it, once", JSON.stringify(sent()) === '[{"at_hour":7,"at_minute":30}]' && q('[data-k="time"]').value === "07:30", sent());
    q('[data-k="time"]').focus(); q('[data-k="time"]').value = "08:15"; w.settingsShow("sec-overview"); await settle(w);
    T.check("a time typed in full and left with the page is saved, once", JSON.stringify(sent()[1]) === '{"at_hour":8,"at_minute":15}' && sent().length === 2 && q(".set-fold").hidden, sent());
    w.settingsShow("sec-models"); await settle(w); w.__click(q(".set-chev")); await settle(w, 2);
    q('[data-k="time"]').focus(); q('[data-k="time"]').value = ""; q('[data-k="time"]').blur(); await settle(w);
    T.check("models-1: a time that is not complete saves nothing and shows the stored one", sent().length === 2 && q('[data-k="time"]').value === "08:15", q('[data-k="time"]').value);
    T.check("models-10: the lede says when no model is woken", /On battery no scheduled run starts unless you allow it below, and the model is never woken\./.test(card().textContent) && !/pauses the schedule/.test(card().textContent),
      card().textContent.slice(0, 500));
    T.check("models-11: result and time are the row's second line; how it started and the median time are one sentence in the fold",
      /^9 of 9 tests passed · (today|yesterday) at \d/.test(q(".set-one .evsum").textContent) && q(".set-fold .evmeta").textContent === "Started by hand, median time per test 700 ms", [q(".set-one").textContent, q(".evmeta") && q(".evmeta").textContent]);
  });

  await scenario("evals: wake", async () => {
    const { w, q, now } = await evals({ can_run: false, reason: "the model is asleep", wakeable: true });
    const run = q('[data-act="run"]');
    T.check("models-2: asleep, the button offers the wake", run.textContent.trim() === "Wake and run" && !run.disabled && run.getAttribute("aria-disabled") !== "true", run.outerHTML);
    T.check("models-2: nothing is woken until it is pressed", posts(w, "/api/evals/run").length === 0);
    w.__click(run); await settle(w);
    T.check("models-2: ...and pressing it asks the server for the wake", JSON.stringify(posts(w, "/api/evals/run")) === '[{"force":true}]', posts(w, "/api/evals/run"));
    now.ev = Object.assign({}, now.ev, { run_error: "wake failed: TimeoutError: x" });
    w.__flushTimers(1); await settle(w, 12);
    T.check("models-2: a wake that failed is said beside the button, without the exception's name",
      q('.set-one [role="alert"]').textContent === "Did not run: timed out" && !/TimeoutError/.test(q(".set-one").textContent), q(".set-one").textContent);
  });
  await scenario("evals: awake or held", async () => {
    let e = await evals({});
    T.check("models-2: awake, the button is Run now and wakes nothing", e.q('[data-act="run"]').textContent.trim() === "Run now");
    const same = e.q('[data-act="run"]'); e.w.__key(e.w.document.body, "Tab"); e.w.hermesEvals.paint(); await settle(e.w, 3);
    T.check("...and a Tab press does not have the next repaint replace it", same.getAttribute("tabindex") === "0" && e.q('[data-act="run"]') === same);
    e.w.__click(e.q('[data-act="run"]')); await settle(e.w);
    T.check("...it posts no force", JSON.stringify(posts(e.w, "/api/evals/run")) === "[{}]", posts(e.w, "/api/evals/run"));
    e = await evals({ can_run: false, reason: "on battery — plug in to run the tests", wakeable: false });
    const run = e.q('[data-act="run"]');
    T.check("models-2: a run that cannot be woken stays held", (run.disabled || run.getAttribute("aria-disabled") === "true") && run.textContent.trim() === "Run now" && /plug in/.test(e.card().textContent), run.outerHTML);
    e = await evals({}, { run: fail(409, "the model is asleep", { wakeable: true, reason: "model asleep" }) });
    e.w.__click(e.q('[data-act="run"]')); await settle(e.w);
    T.check("models-2: a model that fell asleep since the card was read: the refusal, and the wake on the button",
      /Did not start: the model is asleep/.test(e.q(".set-one").textContent) && e.q('[data-act="run"]').textContent.trim() === "Wake and run", e.q(".set-one").textContent);
    e.w.__click(e.q('[data-act="run"]'), { detail: 2 }); await settle(e.w);
    T.check("models-2: ...but the second click of the double-click on Run now does not press it", JSON.stringify(posts(e.w, "/api/evals/run")) === "[{}]", posts(e.w, "/api/evals/run"));
    e.now.run = { ok: true, note: "waking the model" };
    e.w.__click(e.q('[data-act="run"]')); await settle(e.w);
    T.check("models-2: ...and a click of its own does", JSON.stringify(posts(e.w, "/api/evals/run")) === '[{},{"force":true}]', posts(e.w, "/api/evals/run"));
  });
  await scenario("evals: a status read without an answer", async () => {
    const asleep = { can_run: false, reason: "the model is asleep", wakeable: true }, NO = "the model did not come up";
    const { w, q, now } = await evals(asleep), run = () => q('[data-act="run"]'), good = now.ev;
    w.__click(run()); await settle(w);
    now.ev = Object.assign({}, good, { run_error: NO }); w.__flushTimers(1); await settle(w, 12);
    T.check("a wake that failed says why", q(".set-one").textContent.indexOf("Did not run: " + NO) > 0 && run().textContent === "Wake and run", q(".set-one").textContent);
    w.__click(run()); await settle(w);
    now.ev = fail(500, "internal: OSError"); w.__flushTimers(1); await settle(w, 12);
    T.check("the next run, whose status could not be read, is not given the last one's reason and is still the run that is out",
      !/Did not run/.test(q(".set-one").textContent) && run().textContent === "Running…", q(".set-one").textContent);
    now.ev = Object.assign({}, good, { can_run: false, wakeable: false, running: true, note: "case: json" }); w.__flushTimers(1); await settle(w, 12);
    T.check("...and it is asked for again", /Running the tests…/.test(q(".set-one .evsum").textContent) && run().textContent === "Running…", q(".set-one").textContent);
    now.ev = Object.assign({}, now.ev, { note: "case: x" }); w.__flushTimers(1); await settle(w, 12);
    T.check("...the test it is at is said in its own words", q(".set-one .evsum").textContent === "Running the tests: X", q(".set-one").textContent);
    now.ev = good; w.__flushTimers(1); await settle(w, 12);
    const n = gets(w, /api\/evals$/); w.__flushTimers(2); await settle(w, 12);
    T.check("...until the dashboard says it is over: then nothing asks any more", gets(w, /api\/evals$/) === n && run().textContent === "Wake and run" && !/Did not run/.test(q(".set-one").textContent), [gets(w, /api\/evals$/) - n, q(".set-one").textContent]);
  });
  await scenario("evals: opened again", async () => {
    const { w, q, now, card } = await evals({ can_run: false, reason: "the model is asleep", wakeable: true }, { run: fail(409, "the model is asleep", { wakeable: true }) });
    const S = w.hermesEvals.state, n = () => gets(w, /api\/evals$/), old = () => { S.readAt -= 60000; };
    T.check("opening the panel the first time reads it once", n() === 1, n());
    w.__click(q('[data-act="run"]')); await settle(w);
    const t = q('[data-k="time"]'); t.focus(); t.value = "09:4";
    now.ev = Object.assign({}, now.ev, { can_run: true, wakeable: false, reason: "" });
    old(); w.__run("setView('hub')"); await settle(w, 10); w.__run("setView('mind')"); await settle(w, 20);
    T.check("back from another page: one read, and the model that was woken is not called asleep", n() === 2 && q('[data-act="run"]').textContent === "Run now" && !/not loaded|Did not start/.test(q(".set-one").textContent), [n(), q(".set-one").textContent]);
    T.check("...a time left half typed was not saved and is the stored one again", q('[data-k="time"]') === t && t.value === "13:00" && posts(w, "/api/evals/settings").length === 0, t.value);
    T.check("...and the visit starts with the row alone", q(".set-fold").hidden && q(".set-chev").getAttribute("aria-expanded") === "false");
    old(); w.settingsShow("sec-overview"); await settle(w, 10);
    T.check("leaving the panel reads nothing", n() === 2, n());
    let go; const gate = new Promise((r) => { go = r; }), later = Object.assign({}, now.ev, { can_run: false, wakeable: true, reason: "the model is asleep" });
    now.ev = gate.then(() => later);
    w.settingsShow("sec-models"); await settle(w, 10);
    T.check("from another panel: read again, with the card on screen meanwhile", n() === 3 && !q(".evskel") && q('[data-act="run"]').textContent === "Run now", [n(), card().textContent.slice(0, 80)]);
    // a switch stored while that read is out: the read began before it
    now.save = (p) => ({ ok: true, settings: Object.assign({}, SET, p) });
    w.__click(q('[data-act="wake_if_ac"]')); await settle(w, 10);
    go(); await settle(w, 14);
    T.check("...and what it says is drawn; a switch stored meanwhile does not flip back", q('[data-act="run"]').textContent === "Wake and run" && q('[data-act="wake_if_ac"]').getAttribute("aria-checked") === "true",
      [q(".set-one").textContent, q('[data-act="wake_if_ac"]').getAttribute("aria-checked")]);
    now.ev = later; w.settingsShow("sec-overview"); await settle(w, 4); w.settingsShow("sec-models"); await settle(w, 10);
    T.check("...a panel shown twice in two seconds is one opening, and no timer reads", n() === 3 && (w.__flushTimers(3), await settle(w, 10), n() === 3), n());
    w.settingsShow("sec-overview"); await settle(w, 4); old(); w.__run("setView('hub')"); await settle(w, 10); w.__run("setView('mind')"); await settle(w, 20);
    T.check("Settings opened on another panel reads nothing for this one", n() === 3, n());
  });

  await scenario("evals: switches", async () => {
    let stored = Object.assign({}, SET), gate = null, refuse = "";
    const { w, q } = await evals({}, { save: async (p) => {
      if (gate) await gate;
      if (refuse in p) return fail(400, "days must be a whole number");
      stored = Object.assign({}, stored, p); return { ok: true, settings: stored };
    } });
    let go; gate = new Promise((r) => { go = r; });
    w.__click(q('[data-act="require_ac"]')); await settle(w, 2); w.__click(q('[data-act="wake_if_ac"]')); await settle(w, 2);
    T.check("models-9: two switches pressed quickly both show as pressed", q('[data-act="require_ac"]').getAttribute("aria-checked") === "false" && q('[data-act="wake_if_ac"]').getAttribute("aria-checked") === "true");
    go(); gate = null; await settle(w, 14);
    T.check("models-9: ...and both are stored", stored.require_ac === false && stored.wake_if_ac === true && posts(w, "/api/evals/settings").length === 2, posts(w, "/api/evals/settings"));
    gate = new Promise((r) => { go = r; }); refuse = "require_ac";
    w.__click(q('[data-act="require_ac"]')); await settle(w, 2); w.__click(q('[data-act="wake_if_ac"]')); await settle(w, 2);
    go(); gate = null; await settle(w, 14);
    const al = Array.from(q(".evcfg").querySelectorAll('[role="alert"]'));
    T.check("models-9: a refusal stands beside its own switch and the other one is stored", al.length === 1 && al[0].closest(".evrow").contains(q('[data-act="require_ac"]')) &&
      q('[data-act="require_ac"]').getAttribute("aria-checked") === "false" && stored.wake_if_ac === false, al.map((a) => a.textContent));
    refuse = ""; stored = Object.assign({}, stored);
  });

  // ---- Browse Hugging Face ---------------------------------------------------------
  const REPO_OK = { ok: true, verdict: "ok", sha: "a".repeat(40), facts: { model_type: "qwen", license: "mit" } };
  const hub = async (r) => {
    const w = await open("aux_hfhub.js", r), card = () => w.document.getElementById("mind-extra-hfhub");
    const inp = card().querySelector(".hfx-q");
    const type = (s, how) => { inp.value = s; const e = new w.Event("input", { bubbles: true }); e.inputType = how || "insertText"; inp.dispatchEvent(e); };
    return { w, card, inp, type, q: (s) => card().querySelector(s) };
  };
  await scenario("hfhub: add", async () => {
    const { w, inp, q, card } = await hub({ "/api/models/hf/inspect": REPO_OK, "/api/models/hf/import": fail(409, "the repo changed", { stale: true }) });
    w.confirm = () => true;
    inp.value = "org/name"; w.__key(inp, "Enter"); await settle(w, 10);
    T.check("models-29: American spelling in the facts", Array.from(card().querySelectorAll("dt")).some((x) => x.textContent === "License") && !/Licence/.test(card().textContent));
    w.__click(q('[data-hfx="add"]')); await settle(w, 14);
    T.check("models-0: an add refused because the repo changed says so after the new check",
      !!q('.hfx-msg[role="alert"]') && /^Not added: the repo changed since you looked/.test(q('.hfx-msg[role="alert"]').textContent) && !!q('[data-hfx="add"]'), card().textContent.slice(-300));
  });
  await scenario("hfhub: typing", async () => {
    let first = null;
    const { w, q, type, card } = await hub({ "/api/models/hf/inspect": REPO_OK, "/api/models/hf/search": (u) => ({ ok: true, results: [{ id: /q=qwen/.test(u) ? "org/old" : "org/popular" }] }) });
    for (const s of ["org/n", "org/na", "org/nam", "org/name"]) { type(s); await settle(w, 2); }
    T.check("models-15: an id typed by hand is not looked up at every letter", gets(w, /hf\/inspect/) === 0, gets(w, /hf\/inspect/));
    w.__flushTimers(1); await settle(w, 10);
    T.check("models-15: ...but once, after the pause", gets(w, /hf\/inspect/) === 1 && gets(w, /inspect\?id=org%2Fname/) === 1, w.__fetches.map((f) => f.url).filter((u) => /hf/.test(u)));
    type("https://huggingface.co/org/other", "insertFromPaste"); await settle(w, 4);
    T.check("models-15: a pasted link is looked up at once", gets(w, /inspect\?id=org%2Fother/) === 1);
    type("qwen"); await settle(w, 2); w.__click(q('[data-hfx="popular"]')); await settle(w, 4); w.__flushTimers(1); await settle(w, 10);
    T.check("models-16: 'Most downloaded' is not replaced by the search typed before it", gets(w, /search\?q=qwen/) === 0 && /Most downloaded MLX chat models/.test(card().textContent) && /popular/.test(card().textContent), card().textContent.slice(-200));
  });
  await scenario("hfhub: failures", async () => {
    const now = { s: fail(502, "could not reach Hugging Face (no connection)") };
    const { w, inp, q } = await hub({ "/api/models/hf/search": () => now.s, "/api/models/hf/inspect": fail(500, "internal: KeyError: 'x'") });
    inp.value = "qwen"; w.__key(inp, "Enter"); await settle(w, 10);
    const f = () => q(".hfx-fail");
    T.check("models-23: a failed search is one muted sentence and Retry", !!f() && f().querySelector('[role="status"]').textContent === "Could not search Hugging Face: no connection" && f().querySelector("button.ghost").textContent === "Retry" && !q(".hfx-bad"), f() && f().textContent);
    f().querySelector("button").focus(); w.__click(f().querySelector("button")); await settle(w, 10);
    T.check("models-23: ...Retry asks again, and one that fails again keeps the keyboard", gets(w, /search\?q=qwen/) === 2 && w.document.activeElement === f().querySelector("button"), at(w));
    inp.value = "org/name"; w.__key(inp, "Enter"); await settle(w, 10);
    T.check("models-23: a failed check says what failed, never an exception's name", f().querySelector("span").textContent === "Could not check this repo: the dashboard hit an error" && f().querySelector("button").textContent === "Retry", f() && f().textContent);
  });

  // ---- Model advisor --------------------------------------------------------------
  const ADV = SRV && SRV.advisor;
  const advisor = async (state, routes, shut) => {
    const w = await open("aux_advisor.js", Object.assign({ "/api/advisor/state": state }, routes)), card = () => w.document.getElementById("mind-extra-advisor");
    if (!shut) w.__click(card().querySelector('[data-adv-act="more"]'));    // the suggestions are behind "Find another model"
    return { w, card, q: (s) => card().querySelector(s), all: (s) => Array.from(card().querySelectorAll(s)) };
  };
  const M27 = "mlx-community/Qwen3.8-27B-4bit", M9 = "mlx-community/Qwen3.5-9B-4bit", KEY = M27 + "|" + M9;
  const menu = (...ids) => ({ models: ids.map((id, i) => ({ id: id, label: id.split("/")[1], ram: 5, fit: "ok", downloaded: true, active: i === 0 })), mem: { machine_gb: 64 } });
  const addSel = (k) => 'button[data-plan-act="add"][data-plan="' + k + '"]';

  await scenario("advisor: add", async () => {
    let m = menu("a/other");
    const { w, q, all } = await advisor(ADV, { "/api/models": () => m, "/api/models/add": { ok: true } });
    T.check("models-19: a plan with a model the menu lacks can be added", !!q(addSel(KEY)));
    m = menu(M27, M9); m.models[1].downloaded = false;
    q(addSel(KEY)).focus(); w.__click(q(addSel(KEY))); await settle(w, 20);
    T.check("models-19: ...and once it is in the menu the button goes", !q(addSel(KEY)) && /^In the model menu: /.test(q('p[data-msg="' + KEY + '"]').textContent), q('p[data-msg="' + KEY + '"]').textContent);
    const a = w.document.activeElement;
    T.check("models-19: ...the keyboard goes on to the plan's next action", a && a.getAttribute("data-plan") === KEY && a.getAttribute("data-plan-act") === "download" && !a.disabled, at(w));
    T.check("models-19: a plan that still has a model to add keeps its button", all('button[data-plan-act="add"]').length === ADV.result.alternatives.length, all('button[data-plan-act="add"]').length);
  });
  await scenario("advisor: a double-click", async () => {
    let m = menu("a/other"), asked = [];
    const { w, q } = await advisor(ADV, { "/api/models": () => m, "/api/models/add": { ok: true } });
    w.confirm = (t) => { asked.push(t); return false; };
    m = menu(M27, M9); m.models[1].downloaded = false; w.__click(q(addSel(KEY))); await settle(w, 20);
    const dl = q('button[data-plan-act="download"][data-plan="' + KEY + '"]');
    T.check("(Add went, Download is what is under the pointer now)", !q(addSel(KEY)) && !!dl && !dl.disabled);
    w.__click(dl, { detail: 2 }); await settle(w, 10);
    T.check("models-19: the second click of a double-click on Add asks for no download", asked.length === 0 && posts(w, "/api/models/download").length === 0, asked);
    w.__click(dl); await settle(w, 10);
    T.check("...and a click of its own does ask", asked.length === 1 && /^Download /.test(asked[0]), asked);
  });
  await scenario("advisor: in the menu", async () => {
    const st = clone(ADV), rec = st.result.recommended;
    rec.downloaded = rec.primary.downloaded = rec.background.downloaded = true;
    const { q, all } = await advisor(st, { "/api/models": menu(M27, M9) });
    T.check("models-19: what the menu already has is not offered", !q(addSel(KEY)) && all(".adv-alt").length === ADV.result.alternatives.length, all(".adv-alt").length);
    T.check("...and a plan in use, on disk and in the menu is in the table alone, never as a row without a button",
      !q('.adv-alt[data-plan="' + KEY + '"]') && !!q('.adv-tr.on [data-mid="' + M27 + '"]') && all(".adv-acts").every((a) => a.childNodes.length > 0));
  });
  await scenario("advisor: figures", async () => {
    const st = clone(ADV), A = st.result.alternatives;
    const tight = clone(A[0]); tight.primary.id = "x/tight"; tight.badges = ["tight"]; tight.why = "Loads, but uses 46 of 48 GB: expect swapping under heavy use.";
    const bare = clone(A[0]); bare.primary.id = "x/bare"; bare.why = "";
    st.result.alternatives = [A[0], tight, bare];
    const { all } = await advisor(st);
    const li = all("li.adv-alt").filter((l) => l.getAttribute("data-plan") !== KEY), words = (e) => e.textContent.replace(/\s+/g, " "), line = li.map((l) => words(l.querySelector(".adv-alt-s")));
    T.check("models-20: an alternative gives its figures once", / of \d+ GB\): ~\d+ tok\/s in a typical .* first reply after wake ~/.test(words(li[0].querySelector(".adv-why"))) && /^(On this Mac|~[\d.]+ GB to download)$/.test(line[0]), [li[0].textContent]);
    T.check("models-20: a tight one, whose sentence has no speed, still shows it", !/ of a /.test(line[1]) && /tok\/s in a .* first reply after wake ~/.test(line[1]), line[1]);
    T.check("models-20: without the sentence the line has them all", / budget · .*tok\/s in a .* first reply after wake ~/.test(line[2]), line[2]);
  });
  await scenario("advisor: buttons", async () => {
    const st = clone(ADV); st.result.alternatives[0].disk_ok = false;
    const { w, card, q, all } = await advisor(st, { "/api/advisor/answers": fail(500, "OSError: [Errno 28] No space") });
    const off = all(".adv-acts .adv-off");
    T.check("models-21: a held button and its reason are one item of the row", off.length > 0 && off.every((o) => {
      const s = o.parentNode, b = s.querySelector("button");
      return s.className === "adv-act" && s.childNodes.length === 2 && b.disabled && b.getAttribute("aria-describedby") === o.id;
    }) && /\.adv-act\{display:inline-flex;flex-wrap:wrap;/.test(w.document.head.textContent), off.map((o) => o.parentNode.className));
    T.check("also-1: the status line takes no room while it is empty", q(".adv-status").childNodes.length === 0 && /\.adv-status:empty\{min-height:0;margin:0\}/.test(w.document.head.textContent), q(".adv-status").outerHTML);
    w.__click(q('[data-adv-act="save-answers"]')); await settle(w, 10);
    T.check("a refused save names no exception", /Not saved: the dashboard hit an error\./.test(card().textContent) && !/OSError|not available/.test(q(".adv-savebar").textContent), q(".adv-savebar").textContent);
  });
  await scenario("advisor: failed read", async () => {
    let st = DEAD;
    const { w, q, card } = await advisor(() => st, {}, true), f = q(".adv-fail"), b = f && f.querySelector("button");
    T.check("a failed read is the row every card draws: a muted sentence and a quiet Retry on one line", !!b && !q(".adv-err") && f.getAttribute("role") === "status" &&
      f.querySelector("span").textContent === "Could not load the figures and suggestions: the dashboard did not answer" && b.className === "ghost" && b.textContent === "Retry" && Array.from(card().querySelectorAll('[data-adv-act="recheck"]')).filter((x) => !x.closest("[hidden]")).length === 1 &&
      /\.adv-fail\{display:flex;align-items:center;gap:12px;min-height:32px;font-size:13px;line-height:20px;color:var\(--muted\)\}/.test(w.document.head.textContent), card().innerHTML.slice(0, 400));
    st = ADV; w.__click(b); await settle(w, 14);
    T.check("...and Retry reads it", !q(".adv-fail") && !!q(".adv-alt") && q("[data-use]"), card().textContent.slice(0, 200));
  });

  T.done();
})().catch((e) => { T.check("suite ran", false, String(e && e.stack || e)); T.done(); });
