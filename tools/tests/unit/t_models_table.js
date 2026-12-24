// Settings › Models: the models table and "Find another model" behind it
// (page redesign, 2026-12-21; aux_advisor.js + aux_hfhub.js).
//
//   * one row per model that is on this Mac, downloading or failed to: the one
//     in use, the advisor's suggestions in their order, the rest from the
//     fastest down; name, at most one tag, three figures, one action
//   * never behind a chevron: why a model cannot be used here, a failed or
//     running download, a model that is starting, a failed read (with Retry),
//     a save that was refused
//   * the fold is this card's part and the Hugging Face card under it, whoever
//     is drawn first; it survives every repaint and the page's own clearing of
//     the cards, and is closed again on the next visit
//   * the table costs no request: it reads the model menu's own rows
//
// The REAL index.html, expand.js and aux_*.js on the small DOM.
"use strict";
const path = require("path");
const { bootDashboard, harness } = require("./_a11y_dom.js");
const T = harness("models table");
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const settle = async (w, n) => { for (let i = 0; i < (n || 10); i++) await w.__tick(); };
const CAPS = { skills: { total: 1, categories: [], items: [] }, memory: { count: 0, facts: [] }, insights: { sessions: 1, tool_calls: 1, platforms: [], daily: [] } };
const EVIL = "<img src=x onerror=alert(1)>";
const clone = (o) => JSON.parse(JSON.stringify(o));
const words = (n) => String(n ? n.textContent : "").replace(/[\s ]+/g, " ").trim();
const gets = (w, re) => w.__fetches.filter((f) => re.test(f.url)).length;
const posts = (w, url) => w.__fetches.filter((f) => f.url === url && f.init && f.init.method === "POST").map((f) => JSON.parse(f.init.body));
async function scenario(name, fn) {
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}

// ---- what the server says ----------------------------------------------------
const est = (tps, gb, s, more) => Object.assign({ decode_turn_tps: tps, resident_gb: gb, prefill_s: s, turn_ctx: 25000,
  basis: { decode: "formula", resident: "formula", prefill: "formula" }, range: { decode: [tps * 0.8, tps * 1.2], resident: [gb * 0.9, gb * 1.1], prefill: [s * 0.8, s * 1.2] } }, more);
const lane = (id, label, more) => Object.assign({ id: id, label: label, downloaded: true, verified: true, uncensored: false, fit: "ok" }, more);
const plan = (label, p, more) => Object.assign({ kind: "alternative", label: label, primary: p, background: null, downloaded: p.downloaded, download_gb: 0, disk_ok: true,
  verdict: "fits", verified: p.verified, uncensored: p.uncensored, badges: [], notes: [], why: "", summary: { decode_turn_tps: 30, prefill_s: 9 }, estimates: { primary: est(30, 20, 9), background: null } }, more);
const MODELS = { "a/now": est(43, 9.8, 6), "a/rec": est(62.9, 22.8, 9.7), "a/best": est(36, 25, 24), "a/light": est(44, 12, 12, { basis: { decode: "measured-here", resident: "formula", prefill: "formula" } }),
  "a/slow": est(18, 25, 25), "a/quick": est(90, 5, 3), "a/new": est(20, 30, 20) };
const state = (more) => ({ ok: true, hw: { supported: true, ram_gb: 64, disk_free_gb: 300, form: "laptop", chip: { brand: "Apple M5" }, power: {}, gpu_budget: {} },
  limits: { limit_gb: 48, note: "Hermes caps model memory at 50 GB", formula: "f" }, formulas: {}, prefix: {},
  answers: { uses: ["chat"], priority: "balanced", power: null, uncensored_ack: false, saved_at: 1 },
  questions: { uses: [{ key: "chat", label: "Everyday chat" }, { key: "code", label: "Coding help" }], priorities: ["faster", "balanced", "best"], powers: ["ac", "battery"], power_asked: true, uncensored_ack_text: "ack" },
  current: { active: "a/now", background: null, plan: plan("What you run now", lane("a/now", "Now", { uncensored: true })) }, models: clone(MODELS),
  result: Object.assign({ recommended: plan("Recommended", lane("a/rec", "Rec"), { kind: "recommended" }),
    alternatives: [plan("Better answers", lane("a/best", "Best")), plan("Lighter on battery", lane("a/light", "Light"))], wont: [], notes: ["A note."], relaxed: [], current: null, lane: {} }, more) });
const m = (id, label, more) => Object.assign({ id: id, label: label, ram: 10, fit: "ok", downloaded: true, active: false, verified: true, uncensored: false }, more);
const ROWS = () => [m("a/slow", "Slow"), m("a/light", "Light"), m("a/quick", "Quick"), m("a/best", "Best"), m("a/now", "Now", { active: true, uncensored: true }),
  m("a/rec", "Rec"), m("a/elsewhere", "Elsewhere", { downloaded: false })];
const menu = (models, more) => Object.assign({ models: models, mem: { machine_gb: 64 }, disk_free_gb: 300, disk_headroom_gb: 5 }, more);

async function open(routes, aux) {
  const w = await bootDashboard({ repo: REPO, aux: (aux || ["aux_promptbudget.js", "aux_advisor.js", "aux_hfhub.js"]).concat("aux_settings_shell.js"),
    before: (x) => { delete x.toast; }, routes: Object.assign({ "/api/capabilities": CAPS, "/api/models": menu(ROWS()), "/api/advisor/state": state() }, routes) });
  await w.__run("loadModels()"); await settle(w);
  w.__run("setView('mind')"); await settle(w, 14); w.settingsShow("sec-models"); await settle(w, 14);
  const id = (i) => w.document.getElementById(i), card = () => id("mind-extra-advisor");
  const rows = () => Array.from(card().querySelectorAll(".adv-tr:not(.adv-th)"));
  return { w, id, card, rows, hf: () => id("mind-extra-hfhub"), fold: () => id("advisor-fold"), more: () => card().querySelector('[data-adv-act="more"]'),
    row: (n) => rows().find((r) => words(r.querySelector(".adv-nm-t")) === n), names: () => rows().map((r) => words(r.querySelector(".adv-nm-t"))),
    reload: async (p) => { await w.__run("loadModels()"); await settle(w); } };
}
const act = (r) => words(r.querySelector(".adv-do")), tag = (r) => Array.from(r.querySelectorAll(".adv-tag,.adv-unc")).map(words);
const figs = (r) => Array.from(r.querySelectorAll(".adv-c")).map((c) => words(c));

(async function main() {
  await scenario("the rows", async () => {
    const { w, card, rows, row, names } = await open();
    T.check("the one in use, the suggestions in their order, the rest from the fastest down; nothing that is not here",
      names().join() === "Now,Rec,Best,Light,Quick,Slow", names());
    T.check("at most one tag each, in plain words", JSON.stringify(rows().map(tag)) === JSON.stringify([["Uncensored"], ["Recommended"], ["Best answers"], ["Light on battery"], [], []]), rows().map(tag));
    T.check("three figures: tokens per second, memory, first reply", figs(row("Rec")).join("|") === "~63 tok/s|~23 GB|~10 s to first reply" && figs(row("Now"))[1] === "~9.8 GB", figs(row("Rec")));
    T.check("an estimate says ~ where it is read; a figure measured here has none", figs(row("Light")).join("|") === "44 tok/s|~12 GB|~12 s to first reply" && figs(row("Quick"))[0].indexOf("~90") === 0, figs(row("Light")));
    const key = card().querySelector(".adv-key");
    T.check("...and one line under the table says what that means, and what the first reply leaves out", !!key && !key.closest("[hidden]") && /^~ is an estimate, the rest was measured here\. First reply is timed from when the model is loaded, and loading takes about 30–60 s\.$/.test(words(key)) && card().querySelectorAll(".adv-key").length === 1, words(key));
    T.check("the one in use says so and has no button; every other one has [Use]", act(row("Now")) === "In use" && row("Now").getAttribute("aria-current") === "true" && !row("Now").querySelector("button") &&
      rows().slice(1).every((r) => act(r) === "Use" && r.querySelector("button").getAttribute("aria-label") === "Use " + words(r.querySelector(".adv-nm-t"))));
    const th = card().querySelector(".adv-th");
    const heads = Array.from(th.querySelectorAll('.adv-c[role="columnheader"]')).map((c) => c.getAttribute("title"));
    T.check("a table to a screen reader, and the header says these are estimates", !!card().querySelector('[role="table"][aria-label]') && words(th) === "On this MacTokens per secondMemoryFirst replyStatus" &&
      heads.length === 3 && heads.slice(0, 2).every((t) => /^Estimated/.test(t)) && /once the model is loaded$/.test(heads[2]), heads);
    T.check("a figure measured here says that instead", /^Measured here/.test(row("Light").querySelector(".adv-c").getAttribute("title")) && /^Estimated/.test(row("Rec").querySelector(".adv-c").getAttribute("title")));
    T.check("no heading band; its name is on the card", !card().querySelector(":scope>h2") && card().getAttribute("aria-label") === "Models on this Mac");
    T.check("one read of the advisor and none of Hugging Face; nothing is posted", gets(w, /\/api\/advisor\//) === 1 && gets(w, /\/api\/models\/hf/) === 0 && w.__fetches.every((f) => !(f.init && f.init.method === "POST")));
    T.check("no page error", w.__errors.length === 0, w.__errors.map(String));
  });

  await scenario("a figure nobody has", async () => {
    const st = state(); delete st.models["a/slow"]; st.models["a/quick"].prefill_s = null;
    const { row, names } = await open({ "/api/advisor/state": st });
    T.check("a missing figure is a dash", figs(row("Slow")).every((f) => f === "–not known") && figs(row("Quick"))[2] === "–not known", figs(row("Slow")));
    T.check("...and a model without a speed comes last", names()[names().length - 1] === "Slow");
  });

  await scenario("what changes the meaning of a row", async () => {
    const rs = ROWS().concat([
      m("a/huge", "Huge", { fit: "no", ram: 70 }), m("a/tight", "Tight", { fit: "tight", ram: 50 }),
      m("a/failed", "Failed", { verified: false, drilled: true, drill_pass: false, drill_score: 2, drill_of: 6 }), m("a/untested", "Untested", { verified: false }),
      m("a/going", "Going", { downloaded: false, downloading: true, remaining_gb: 7.4 }), m("a/broke", "Broke", { downloaded: false, download_gb: 12, download_error: "the connection dropped" })]);
    const { w, row, names, reload } = await open({ "/api/models": () => menu(rs), "/api/models/download": { ok: true } });
    T.check("one that does not fit has no button and says why", act(row("Huge")) === "Too big" && !row("Huge").querySelector("button") && /Needs ~70 GB · this Mac has 64 GB/.test(words(row("Huge"))), words(row("Huge")));
    T.check("a tight one can be used and says what to expect", act(row("Tight")) === "Use" && /tight, expect swapping/.test(words(row("Tight").querySelector(".adv-note.warn"))), words(row("Tight")));
    T.check("one that failed the tool test says so in its row", /Failed the tool test: 2 of 6/.test(words(row("Failed").querySelector(".adv-note"))), words(row("Failed")));
    T.check("one never tested says so in its row, and at the button where the test is", words(row("Untested").querySelector(".adv-note")) === "Not yet tested with tools" && !row("Untested").querySelector(".adv-note.warn") && /Not yet verified for tools \(model menu › Details › Drill\)/.test(row("Untested").querySelector("button").title), words(row("Untested")));
    T.check("a download in progress is a row, with what is left", act(row("Going")) === "Downloading" && words(row("Going").querySelector(".adv-note")) === "7.4 GB to go" && !row("Going").querySelector("button"), words(row("Going")));
    T.check("a failed one says why and can be tried again", act(row("Broke")) === "Retry" && /The download failed: the connection dropped/.test(words(row("Broke").querySelector(".adv-note.bad"))) && row("Broke").querySelector("button").getAttribute("aria-label") === "Retry the download of Broke", words(row("Broke")));
    T.check("both come after what is here", names().slice(-2).join() === "Going,Broke", names());
    const asked = []; w.confirm = (t) => { asked.push(t); return true; };
    w.__click(row("Broke").querySelector("button")); await settle(w);
    T.check("...Retry is the model menu's own download, its question included", asked.length === 1 && /Broke/.test(asked[0]) && JSON.stringify(posts(w, "/api/models/download")) === '[{"id":"a/broke"}]', [asked, posts(w, "/api/models/download")]);
    Object.assign(rs.find((x) => x.id === "a/going"), { downloaded: true, downloading: false }); await reload();
    T.check("a finished download can be used at once, without asking the advisor again", act(row("Going")) === "Use" && gets(w, /\/api\/advisor\/state/) === 1);
  });

  // the advisor's own reason against a model was only in a tooltip
  await scenario("what the advisor has against a model", async () => {
    const st = state(), rs = ROWS().concat(m("a/both", "Both", { verified: false }), m("a/other", "Other"));
    st.result.wont = [{ id: "a/slow", label: "Slow", kind: "slow", reason: "Slower than 6 tok/s in a typical turn (about 4)" }, { id: "a/quick", label: "Quick", kind: "small", reason: "Too small for tools: agent quality 3 of 10" },
      { id: "a/both", label: "Both", kind: "vision", reason: "Text only (no images)" }, { id: "a/other", label: "Other", kind: "memory", reason: "Needs 60 GB" }];
    const { row } = await open({ "/api/models": menu(rs), "/api/advisor/state": st });
    const note = (n) => words(row(n).querySelector(".adv-note"));
    T.check("its first words are in the row, the rest at the button", note("Slow") === "Slower than 6 tok/s in a typical turn" && note("Quick") === "Too small for tools" && row("Slow").querySelector("button").title === "Slower than 6 tok/s in a typical turn (about 4)" && !!row("Slow").querySelector(".adv-note.warn"), [note("Slow"), note("Quick")]);
    T.check("two things to know are one line", note("Both") === "Text only · Not yet tested with tools", note("Both"));
    T.check("memory is judged by the row's own fit, not said twice", !row("Other").querySelector(".adv-note"), words(row("Other")));
  });

  // one ranking, one turn length: a row with a plan was timed on 25K tokens and
  // the row under it on 8K
  await scenario("the figures of another ranking", async () => {
    const other = clone(state().result), all = clone(MODELS);
    for (const id of Object.keys(all)) all[id].prefill_s = 3;
    const { w, card, rows, more } = await open({ "/api/advisor/rank": { ok: true, result: other, models: all } });
    const first = () => rows().map((r) => figs(r)[2]);
    T.check("saved answers: the figures that came with them", first()[0] === "~6 s to first reply" && first()[4] === "~3 s to first reply", first());
    w.__click(more()); await settle(w);
    const c = card().querySelector('input[data-use="code"]'); c.checked = true; c.dispatchEvent(new w.Event("change", { bubbles: true }));
    w.__flushTimers(1); await settle(w);
    T.check("trying an answer: every row has the figures of that ranking, suggested or not", first().every((t) => t === "~3 s to first reply"), first());
  });

  await scenario("what to know about the recommended one", async () => {
    const st = state(); st.result.recommended.notes = ["The assistant can use at most 65,536 tokens here."];
    const { w, id, card, fold, more } = await open({ "/api/advisor/state": st });
    w.__click(more()); await settle(w); w.__click(w.document.querySelector('[data-adv-act="how"]')); await settle(w);
    const t = "The assistant can use at most 65,536 tokens here.", n = (el) => words(el).split(t).length - 1;
    T.check("it is said under Suggested for this Mac, although that model is already here", n(fold().querySelector('[data-adv-part="res"]')) === 1 && !!fold().querySelector(".adv-fh"), words(fold()).slice(-300));
    T.check("...and once", n(card()) + n(id("mind-extra-hfhub")) === 1, [n(card()), n(id("mind-extra-hfhub"))]);
  });

  await scenario("a download that failed", async () => {
    const full = m("a/full", "Full", { downloaded: false, download_gb: 40, download_error: "the connection dropped" }), huge = m("a/huge", "Huge", { fit: "no", ram: 70, downloaded: false, download_error: "the connection dropped" }),
      broke = m("a/broke", "Broke", { downloaded: false, download_gb: 12, download_error: "the connection dropped" }), rs = ROWS().concat(full, huge, broke);
    const now = { a: { ok: false, error: "could not start the download: no space" }, n: 0 };
    const { w, card, row, reload } = await open({ "/api/models": () => menu(rs, { disk_free_gb: 30 }), "/api/models/download": () => { now.n++; return now.a; } });
    const said = () => words(card().querySelector('p[data-msg="use"]'));
    w.confirm = () => true;
    const b = row("Full").querySelector("button");
    T.check("no room for it: Retry is held, and the row says what is needed", act(row("Full")) === "Retry" && b.getAttribute("aria-disabled") === "true" && /The download failed: the connection dropped\. .*(40 GB|disk)/.test(words(row("Full").querySelector(".adv-note.bad"))), words(row("Full")));
    w.__click(b); await settle(w);
    T.check("...and pressing it asks nothing of the server", now.n === 0 && said() === "", [now.n, said()]);
    T.check("one that could never run here has no Retry", act(row("Huge")) === "Too big" && !row("Huge").querySelector("button"), words(row("Huge")));
    const r = row("Broke").querySelector("button"); r.focus(); w.__click(r); await settle(w);
    T.check("a Retry that the dashboard refused says why, under the table, with the keyboard where it was", now.n === 1 && said() === "The download of Broke did not start: could not start the download: no space." && !!card().querySelector('p[data-msg="use"].bad') && w.document.activeElement === row("Broke").querySelector("button"), [now.n, said()]);
    now.a = { __reject: "network down" }; w.__click(row("Broke").querySelector("button")); await settle(w);
    T.check("...so does one nobody answered", said() === "The download of Broke did not start: the dashboard did not answer.", said());
    now.a = { __status: 500, body: { ok: false } }; w.__click(row("Broke").querySelector("button")); await settle(w);
    T.check("...and an answer without a reason", said() === "The download of Broke did not start: HTTP 500.", said());
    now.a = { ok: true }; w.__click(row("Broke").querySelector("button")); await settle(w);
    T.check("one that starts takes the reason away and says Downloading", said() === "" && now.n === 4 && act(row("Broke")) === "Downloading", [now.n, said(), act(row("Broke"))]);
    await reload(); w.confirm = () => false; w.__click(row("Broke").querySelector("button")); await settle(w);
    T.check("No is not a failure", said() === "" && now.n === 4, said());
  });

  await scenario("the state of the one in use", async () => {
    const now = { m: menu(ROWS()) };
    const { w, row, reload } = await open({ "/api/models": () => now.m, "/v1/models": { ok: true } });
    const dot = () => row("Now").querySelector(".pdot").className;
    w.__run("modelOnline=true;paintModel()"); await reload();
    T.check("awake: a filled dot and In use", dot() === "pdot on" && act(row("Now")) === "In use", dot());
    now.m = menu(ROWS(), { idle_suspended: true }); await reload();
    T.check("asleep: a hollow dot, still In use (it wakes with the next message)", dot() === "pdot idle" && act(row("Now")) === "In use" && /wakes/.test(row("Now").querySelector(".pdot").title), dot());
    now.m = menu(ROWS(), { paused: true }); await reload();
    T.check("paused says Paused", dot() === "pdot paused" && act(row("Now")) === "Paused", [dot(), act(row("Now"))]);
    now.m = menu(ROWS(), { starting: true }); await reload();
    T.check("loading says Starting…", dot() === "pdot busy" && act(row("Now")) === "Starting…", [dot(), act(row("Now"))]);
  });

  await scenario("[Use]", async () => {
    const now = { m: menu(ROWS()) };
    const { w, card, row } = await open({ "/api/models": () => now.m, "/api/models/switch": () => { now.m = menu(ROWS().map((x) => Object.assign(x, { active: x.id === "a/rec" })), { starting: true }); return { ok: true, loading: true }; } });
    const asked = []; let yes = false; w.confirm = (t) => { asked.push(t); return yes; };
    const b = row("Rec").querySelector("button"); b.focus();
    w.__click(b, { detail: 2 }); await settle(w);
    T.check("the second click of a double-click does nothing", asked.length === 0);
    w.__click(b); await settle(w);
    T.check("it asks the model menu's question; No changes nothing and keeps the keyboard", asked.length === 1 && /^Switch the agent to Rec\?/.test(asked[0]) && posts(w, "/api/models/switch").length === 0 && w.document.activeElement === row("Rec").querySelector("button"), asked);
    yes = true; w.__click(row("Rec").querySelector("button")); await settle(w, 30); await w.__run("loadModels()"); await settle(w);
    T.check("Yes is one switch, and the row says that it is starting", JSON.stringify(posts(w, "/api/models/switch")) === '[{"id":"a/rec"}]' && act(row("Rec")) === "Starting…" && row("Now").querySelector("button"), [posts(w, "/api/models/switch"), words(card()).slice(0, 200)]);
  });

  // the row that is loading was given away by a click that switched nothing
  await scenario("[Use] while another one is loading", async () => {
    const rs = (a) => ROWS().map((x) => Object.assign(x, { active: x.id === a })), now = { m: menu(ROWS()), sw: { ok: true, loading: true } };
    const { w, row, reload } = await open({ "/api/models": () => now.m, "/api/models/switch": () => now.sw });
    let yes = true; w.confirm = () => yes;
    const use = async (n) => { w.__click(row(n).querySelector("button")); await settle(w, 30); };
    const starting = () => Array.from(w.document.querySelectorAll("#mind-extra-advisor .adv-do")).filter((x) => /Starting/.test(words(x))).length;
    // the menu has not caught up yet, and no model answers
    now.m = menu(rs("a/now"), { starting: true }); w.__run("modelOnline=false"); await reload();
    await use("Rec"); await reload();
    T.check("the one that was picked says Starting…, before the menu does", act(row("Rec")) === "Starting…" && starting() === 1, words(row("Rec")));
    yes = false; await use("Best"); await reload();
    T.check("No to another one leaves it there", act(row("Rec")) === "Starting…" && act(row("Best")) === "Use" && starting() === 1, [act(row("Rec")), act(row("Best"))]);
    yes = true; now.sw = { ok: false, error: "a switch is already running" }; await use("Best"); await reload();
    T.check("...so does one the dashboard refused", act(row("Best")) === "Use" && act(row("Rec")) === "Starting…" && starting() === 1, [act(row("Rec")), act(row("Best"))]);
  });

  await scenario("an uncensored one", async () => {
    const rs = ROWS().concat(m("a/free", "Free", { uncensored: true })), st = state();
    st.result.alternatives.push(plan("Uncensored", lane("a/free", "Free", { uncensored: true }), { uncensored: true }));
    const { w, row } = await open({ "/api/models": menu(rs), "/api/advisor/state": st, "/api/models/switch": { ok: true } });
    T.check("Uncensored takes the place of every other tag", tag(row("Free")).join() === "Uncensored");
    const asked = []; w.confirm = (t) => { asked.push(t); return false; };
    w.__click(row("Free").querySelector("button")); await settle(w);
    T.check("[Use] asks for the acknowledgement with the question, and No sends nothing", asked.length === 1 && /\n\nack\n\n/.test(asked[0]) && posts(w, "/api/models/switch").length === 0, asked);
  });

  await scenario("the fold", async () => {
    const { w, id, card, hf, fold, more } = await open({ "/api/models/hf/search": { ok: true, results: [] } });
    T.check("closed on arrival, both halves", fold().hidden && hf().hidden && more().getAttribute("aria-expanded") === "false" && !card().hasAttribute("data-join"));
    T.check("its button names both halves", more().getAttribute("aria-controls") === "advisor-fold mind-extra-hfhub");
    more().focus(); w.__click(more()); await settle(w);
    T.check("open: the questions, then Hugging Face joined under them; the focus stays", !fold().hidden && !hf().hidden && more().getAttribute("aria-expanded") === "true" && w.document.activeElement === more() &&
      card().getAttribute("data-join") === "first" && hf().getAttribute("data-join") === "last" && card().nextElementSibling === hf());
    T.check("nothing to suggest is one sentence", /Every suggestion is already on this Mac/.test(words(fold())) && !fold().querySelector(".adv-alt"));
    const how = () => w.document.querySelector('[data-adv-act="how"]');
    T.check("'How this is worked out' is the last line, closed", hf().contains(how()) && id("advisor-how").hidden && how().getAttribute("aria-controls") === "advisor-how");
    w.__click(how()); await settle(w);
    T.check("...and holds the machine, the limit, the notes and Re-check", !id("advisor-how").hidden && /Apple M5/.test(words(id("advisor-how"))) && /48 GB of 64 GB/.test(words(id("advisor-how").querySelector('[data-row="memory-limit"]'))) &&
      /A note\./.test(words(id("advisor-how"))) && /Last analyzed \d{1,2}:\d\d (AM|PM)/.test(words(id("advisor-how"))) && !!id("advisor-how").querySelector('[data-adv-act="recheck"]'), words(id("advisor-how")).slice(0, 300));
    const inp = hf().querySelector(".hfx-q"); inp.value = "qwen half ty"; inp.focus();
    await w.__run("loadModels()"); await settle(w); w.__run("mindExtras()"); await settle(w, 20);
    T.check("the page's own refresh keeps it open, with the half-typed name and the caret", !fold().hidden && !hf().hidden && !id("advisor-how").hidden && hf().querySelector(".hfx-q") === inp && inp.value === "qwen half ty" && w.document.activeElement === inp,
      [fold() && fold().hidden, hf().hidden, w.document.activeElement && w.document.activeElement.className]);
    w.settingsShow("sec-overview"); await settle(w); w.settingsShow("sec-models"); await settle(w);
    T.check("the next visit starts closed", fold().hidden && hf().hidden && id("advisor-how").hidden && more().getAttribute("aria-expanded") === "false");
  });

  await scenario("either half first", async () => {
    for (const aux of [["aux_promptbudget.js", "aux_hfhub.js", "aux_advisor.js"], ["aux_advisor.js", "aux_hfhub.js"], ["aux_advisor.js"]]) {
      const { w, card, hf, fold, more } = await open({}, aux);
      const two = aux.indexOf("aux_hfhub.js") >= 0;
      T.check(aux.join(" ") + ": hidden until it is opened", fold().hidden && (!two || hf().hidden));
      w.__click(more()); await settle(w);
      T.check("...then complete, How this is worked out at its end", !fold().hidden && (!two || !hf().hidden) && (two ? hf() : fold()).contains(w.document.querySelector('[data-adv-act="how"]')) && w.document.querySelectorAll('[data-adv-act="how"]').length === 1 &&
        (two || !card().hasAttribute("data-join")));
    }
    const { hf } = await open({}, ["aux_hfhub.js"]);
    T.check("without the advisor the search stands on its own, in plain sight", !!hf() && !hf().hidden && !hf().hasAttribute("data-join"));
  });

  await scenario("Browse Hugging Face…", async () => {
    const { w, hf, fold } = await open();
    w.__run("setView('hub')"); await settle(w);
    w.hermesHF.open(); await settle(w, 20);
    T.check("the model menu's row opens the fold and puts the keyboard in the search", !fold().hidden && !hf().hidden && w.document.activeElement === hf().querySelector(".hfx-q"), w.document.activeElement && w.document.activeElement.outerHTML.slice(0, 100));
  });

  // it used to go to the search once, before the cards above it were drawn: the
  // page then ended up at its top, with the search out of sight
  await scenario("Browse Hugging Face… keeps its place while the page is drawn", async () => {
    let come; const held = new Promise((r) => { come = r; });
    const { w, card, hf, more } = await open({ "/api/advisor/state": () => held });
    const jumps = []; w.Element.prototype.scrollIntoView = function () { jumps.push(this.id || this.className); };
    const asked = [], show = w.settingsShow; w.settingsShow = function (sec, row) { asked.push([sec, row]); return show.apply(this, arguments); };
    w.hermesHF.open(); await settle(w);
    T.check("the page's own jump goes to the card, which holds the place", JSON.stringify(asked) === '[["models","mind-extra-hfhub"]]' && jumps.length === 0 && /@mind-extra-hfhub$/.test(w.location.hash), [asked, jumps, w.location.hash]);
    come(state()); await settle(w, 20);
    T.check("...and it is open, once, with the keyboard in the search, when the rest has come", !hf().hidden && more().getAttribute("aria-expanded") === "true" && card().getAttribute("data-join") === "first" && w.document.activeElement === hf().querySelector(".hfx-q"), more().outerHTML.slice(0, 160));
  });

  await scenario("the settings search finds the folded lines", async () => {
    const { w, id, fold, more } = await open(), s = id("set-search");
    const go = async (q) => {
      w.settingsShow("sec-overview"); await settle(w); Array.from(w.document.querySelectorAll(".set-flash")).forEach((e) => e.classList.remove("set-flash")); s.focus(); s.value = q; s.dispatchEvent(new w.Event("input", { bubbles: true }));
      const t = Array.from(w.document.querySelectorAll(".set-hit .h-t")).map(words); w.__key(s, "Enter"); await settle(w);
      return [t[0], Array.from(w.document.querySelectorAll(".set-flash")).map((e) => e.getAttribute("data-adv-act") || e.id || e.getAttribute("data-row")).join()];
    };
    const a = await go("find another model");
    T.check("Find another model: found by that name, opened, its line shown", a.join() === "Find another model,more" && !fold().hidden && more().getAttribute("aria-expanded") === "true" && id("advisor-how").hidden, a);
    const b = await go("how this is worked out");
    T.check("How this is worked out: the same, with both folds opened", b.join() === "How this is worked out,how" && !fold().hidden && !id("advisor-how").hidden, b);
    const c = await go("memory a model may use");
    T.check("...and a line in there still goes to that line", c.join() === "Memory a model may use,memory-limit", c);
  });

  // ---- a ranking is only ever shown for the answers it was asked for
  const QS = { uses: [{ key: "chat", label: "Everyday chat" }, { key: "code", label: "Coding help" }, { key: "uncensored", label: "Unfiltered research" }], priorities: ["faster", "balanced", "best"], powers: ["ac", "battery"], power_asked: true, uncensored_ack_text: "ack" };
  const tick = async (w, el, on) => { el.checked = on; el.dispatchEvent(new w.Event("change", { bubbles: true })); await settle(w); };
  await scenario("the acknowledgement is withdrawn while other answers are tried out", async () => {
    const unc = plan("Uncensored", lane("a/unc", "Zed", { uncensored: true, downloaded: false }), { downloaded: false, download_gb: 16 });
    const db = { uses: ["chat", "uncensored"], priority: "balanced", power: null, uncensored_ack: true, saved_at: 1 };
    // the server names it only for that use, and only while the acknowledgement is stored
    const ranked = (uses) => Object.assign(clone(state().result), { alternatives: uses.indexOf("uncensored") >= 0 && db.uncensored_ack ? [clone(unc)] : [] });
    let down = false;
    const { w, card, id, fold, more } = await open({ "/api/advisor/state": () => Object.assign(state(), { questions: QS, answers: clone(db), result: ranked(db.uses) }),
      "/api/advisor/rank": (u) => down ? { __reject: "network down" } : { ok: true, result: ranked(/uses=([^&]*)/.exec(decodeURIComponent(String(u)))[1].split(",")) },
      "/api/advisor/answers": (u, init) => { db.uncensored_ack = JSON.parse(init.body).uncensored_ack; if (!db.uncensored_ack) db.uses = ["chat"]; return { ok: true, answers: clone(db) }; } });
    const offered = () => /Zed/.test(words(fold())) || /Zed/.test(words(id("advisor-how")));
    w.__click(more()); await settle(w);
    T.check("while it is stored the uncensored suggestion is there", offered());
    await tick(w, card().querySelector('input[data-use="code"]'), true); w.__flushTimers(1); await settle(w);
    down = true;                       // the ranking that would drop it never comes
    await tick(w, card().querySelector("input[data-ack]"), false);
    T.check("withdrawn: it is gone at once, from the list and from How this is worked out", !offered(), words(fold().querySelector(".adv-sug")));
    w.__flushTimers(1); await settle(w);
    T.check("...and stays gone when the new ranking fails, which is said", !offered() && /Could not re-rank/.test(words(card())), words(fold().querySelector(".adv-sug")));
    down = false;
    w.settingsShow("sec-overview"); await settle(w); w.settingsShow("sec-models"); await settle(w); w.__click(more()); await settle(w);
    T.check("...and when the page is left and opened again", !offered() && !card().querySelector('[data-plan-act="download"]'), words(fold().querySelector(".adv-sug")));
    w.__flushTimers(1); await settle(w);
    T.check("...where the ranking is asked for again", !offered() && !/Could not re-rank/.test(words(card())), words(card()).slice(-200));
  });

  await scenario("answers saved while their ranking had failed", async () => {
    for (const first of ["ranking", "saving"]) {
      const other = clone(state().result); other.recommended = plan("Recommended", lane("a/best", "Best"), { kind: "recommended" }); other.alternatives = [];
      let down = false; const db = { uses: ["chat"], priority: "balanced", power: null, uncensored_ack: false, saved_at: 1 };
      const { w, card, row, more } = await open({ "/api/advisor/rank": () => down ? { __reject: "network down" } : { ok: true, result: clone(other) },
        "/api/advisor/answers": (u, init) => { Object.assign(db, JSON.parse(init.body)); return { ok: true, answers: clone(db) }; } });
      const said = () => /Could not re-rank: the dashboard did not answer/.test(words(card()));
      const save = async () => { w.__click(card().querySelector('[data-adv-act="save-answers"]')); await settle(w); };
      w.__click(more()); await settle(w); down = true;
      await tick(w, card().querySelector('input[data-use="code"]'), true);
      if (first === "saving") await save();
      w.__flushTimers(1); await settle(w);
      if (first === "ranking") await save();
      T.check("the " + first + " first: saved, and the failed ranking is still said", db.uses.join() === "chat,code" && said(), [db.uses, words(card()).slice(0, 200)]);
      w.settingsShow("sec-overview"); await settle(w); down = false;
      w.__flushTimers(1); await settle(w); w.settingsShow("sec-models"); await settle(w);
      T.check("...leaving asks once more, so that the tags are for the saved answers", tag(row("Best")).join() === "Recommended" && tag(row("Rec")).length === 0 && !said() && gets(w, /\/api\/advisor\/rank/) === 2, [tag(row("Best")), tag(row("Rec")), gets(w, /\/api\/advisor\/rank/)]);
      const n = gets(w, /\/api\/advisor\//); w.settingsShow("sec-overview"); await settle(w); w.__flushTimers(1); await settle(w); w.settingsShow("sec-models"); await settle(w);
      T.check("...and a ranking that is right is not asked for again", gets(w, /\/api\/advisor\//) === n);
    }
  });

  await scenario("answers that were only tried out", async () => {
    const other = clone(state().result); other.recommended = plan("Recommended", lane("a/best", "Best"), { kind: "recommended" }); other.alternatives = [];
    const { w, card, row, more } = await open({ "/api/advisor/rank": { ok: true, result: other }, "/api/advisor/answers": { __status: 500, body: { ok: false, error: "OSError: no" } } });
    w.__click(more()); await settle(w);
    const c = card().querySelector('input[data-use="code"]'); c.checked = true; c.dispatchEvent(new w.Event("change", { bubbles: true }));
    w.__flushTimers(1); await settle(w);
    T.check("trying an answer moves the tag", tag(row("Best")).join() === "Recommended" && tag(row("Rec")).length === 0, tag(row("Best")));
    w.__click(card().querySelector('[data-adv-act="save-answers"]')); await settle(w);
    w.__click(more()); await settle(w);
    T.check("a refused save is still said when the fold is closed", /Not saved: the dashboard hit an error/.test(words(more())) && !!more().querySelector(".adv-more-s.bad"), words(more()));
    w.settingsShow("sec-overview"); await settle(w); w.settingsShow("sec-models"); await settle(w);
    T.check("...and the next visit is back to the saved answers", tag(row("Rec")).join() === "Recommended" && tag(row("Best")).join() === "Best answers" && !card().querySelector('input[data-use="code"]').checked, [tag(row("Rec")), tag(row("Best"))]);
  });

  // leaving the page while the answers are on their way
  await scenario("leaving while the answers are being saved", async () => {
    for (const ok of [true, false]) {
      const other = clone(state().result); other.recommended = plan("Recommended", lane("a/best", "Best"), { kind: "recommended" }); other.alternatives = [];
      let open_; const held = new Promise((r) => { open_ = r; });
      const { w, card, row, more } = await open({ "/api/advisor/rank": { ok: true, result: other }, "/api/advisor/answers": () => held });
      const code = () => card().querySelector('input[data-use="code"]');
      w.__click(more()); await settle(w);
      code().checked = true; code().dispatchEvent(new w.Event("change", { bubbles: true })); w.__flushTimers(1); await settle(w);
      w.__click(card().querySelector('[data-adv-act="save-answers"]')); await settle(w);
      w.settingsShow("sec-overview"); await settle(w);
      open_(ok ? { ok: true, answers: { uses: ["chat", "code"], priority: "balanced", power: null, uncensored_ack: false, saved_at: 2 } } : { __status: 500, body: { ok: false, error: "OSError: no" } });
      await settle(w); w.__flushTimers(1); await settle(w); w.settingsShow("sec-models"); await settle(w);
      if (ok) T.check("saved after the page was left: they are the answers now", code().checked && tag(row("Best")).join() === "Recommended" && !card().querySelector('[data-adv-act="save-answers"]') && !card().querySelector(".adv-more-s.bad"), [code().checked, words(more())]);
      else T.check("refused after the page was left: the closed line says so, and what was picked is still there to save", /Not saved: the dashboard hit an error/.test(words(more())) && code().checked && !!card().querySelector('[data-adv-act="save-answers"]'), [words(more()), code().checked]);
    }
  });

  // a failure in the Hugging Face half, while the fold is closed
  await scenario("a failure behind the closed fold", async () => {
    const { w, card, more } = await open(), bad = () => !!card().querySelector(".adv-more-s.bad");
    w.hermesAdvisor.failed("hf:x/y", "y: disk " + EVIL);
    T.check("the closed line says it, as text", words(more()).indexOf("y: disk " + EVIL) >= 0 && bad() && !card().querySelector("img"), words(more()));
    w.__click(more()); await settle(w);
    T.check("open, it is said where it happened, not here", !bad());
    w.__click(more()); await settle(w); w.hermesAdvisor.failed("hf:x/y", "");
    T.check("a new try takes it away", !bad() && words(more()) === "Find another modelSuggestions for this Mac, or search Hugging Face", words(more()));
  });

  // the focus lands on something that can be seen
  await scenario("where the keyboard goes when its button is gone", async () => {
    const now = { s: { __reject: "network down" } };
    const { w, card } = await open({ "/api/advisor/state": () => now.s });
    const seen = (el) => el !== w.document.body && !el.closest("[hidden]") && !el.closest(".adv-vh");
    const b = card().querySelector('[data-adv-part="tab"] [data-adv-act="recheck"]'); b.focus();
    now.s = state(); w.__click(b); await settle(w, 14);
    const at = w.document.activeElement;
    T.check("a Retry that worked: to the table, not to a hidden heading", card().contains(at) && seen(at) && !card().querySelector('[data-adv-part="tab"] [data-adv-act="recheck"]'), at.outerHTML.slice(0, 120));
  });

  await scenario("the plan in use, under How this is worked out", async () => {
    // a verdict is said once: a chip only where the sentence does not begin with it
    const chip = async (verdict, why) => {
      const s = state(); s.current.plan.verdict = verdict; s.current.plan.why = why;
      const { id } = await open({ "/api/advisor/state": s });
      return words(id("advisor-how").querySelector(".adv-verdict"));
    };
    T.check("fits, and the sentence says so: no chip", await chip("fits", "Fits (9.8 of 48 GB): 43 tok/s.") === "");
    T.check("tight, or fits without the sentence: the chip stands", await chip("tight", "Tight (45 of 48 GB).") !== "" && await chip("fits", "") === "fits");
    const s = state(), FIT = "Fits (23 of 48 GB): ~63.5 tok/s in a typical 25K-token turn, first reply after wake ~10 s.";
    const UNC = "Uncensored: no refusals and no more accurate; the approval gate is the brake.", NEW = "Not yet verified for tools: run the drill.";
    s.result.recommended.why = FIT + " The Big would load but runs at ~5 tok/s here.";
    s.result.alternatives[0].why = UNC + " " + FIT + " " + NEW;
    s.result.alternatives[1].why = FIT;
    s.result.alternatives.push(plan("Not here", lane("a/new", "New", { downloaded: false }), { why: FIT + " Only in the list." }));
    s.current.plan.why = FIT;
    const { id, fold } = await open({ "/api/advisor/state": s }), how = id("advisor-how"), hp = Array.from(how.querySelectorAll(".adv-hp")).map((x) => Array.from(x.querySelectorAll(".adv-why")).map(words).join("|"));
    T.check("a suggestion already on this Mac keeps its reason, less the figures its line says", hp[0] === "The Big would load but runs at ~5 tok/s here.", hp);
    T.check("...the uncensored warning and the not-verified line whole; a reason that is only figures is not said twice", hp[1] === UNC + " " + NEW && hp[2] === "", hp);
    T.check("...and a suggestion that is not here has its reason once, in the list", hp[3] === "" && /Only in the list/.test(words(fold())), hp);
    T.check("no background lane: what runs the briefings is said", /Briefings and news run on the assistant\./.test(words(how)));
  });

  await scenario("the figures as columns, or as a line under the name", async () => {
    const { w } = await open(), css = w.hermesAdvisor.css(), at = Array.from(new Set(css.match(/:where\(\.stage\[data-room~="\d+"\]\) \S+ \S+/g) || []));
    // 881px of page is a table of 815: 336 for the longest name with its tag,
    // 420 for the columns, 56 of padding. One px less and a name would wrap.
    T.check("both parts of the card change at the same width, and that width holds the longest name", /\.adv-figs/.test(at) && /\.adv-more/.test(at) && at.every((x) => x.includes('~="880"')), at);
    // "–" has no unit to tell it by there, so it is out of sight; display:none
    // would take the cell out of the row for a screen reader too
    const none = (css.match(/[^{}]*\.adv-c\.none[^{}]*\{[^{}]*\}/g) || []).join("\n");
    T.check("a figure that is not known leaves the line, but not the table", /clip/.test(none) && !/display:\s*none/.test(none), none);
  });

  await scenario("reads that fail", async () => {
    const now = { m: { __reject: "network down" }, s: { __reject: "network down" } };
    const { w, card, names } = await open({ "/api/models": () => now.m, "/api/advisor/state": () => now.s });
    T.check("the advisor: said in the card with Retry, not behind the chevron", /Could not load the figures and suggestions: the dashboard did not answer/.test(words(card().querySelector('[data-adv-part="tab"]'))) && !!card().querySelector('[data-adv-part="tab"] [data-adv-act="recheck"]'), words(card()).slice(0, 200));
    now.s = state(); w.__click(card().querySelector('[data-adv-part="tab"] [data-adv-act="recheck"]')); await settle(w, 14);
    T.check("no model menu yet: the table is what the advisor knows", names().join() === "Now,Rec,Best,Light", names());
    const n = gets(w, /\/api\/models$/); w.__flushTimers(3); await settle(w);
    const b = card().querySelector('[data-adv-act="menu"]');
    T.check("the list of models that never came is said, with Retry", /Could not load the list of models/.test(words(card())) && !!b, words(card()).slice(0, 300));
    now.m = menu(ROWS()); w.__click(b); await settle(w, 14);
    T.check("...and Retry reads it, once", names().length === 6 && !card().querySelector('[data-adv-act="menu"]') && gets(w, /\/api\/models$/) >= n + 1, names());
    now.s = { __reject: "network down" }; w.hermesAdvisor.recheck(); await settle(w, 14);
    T.check("a Re-check that failed keeps the rows and says so under them", names().length === 6 && card().querySelectorAll('[data-adv-part="tab"] .adv-fail').length === 1, words(card().querySelector('[data-adv-part="tab"]')).slice(-160));
  });

  await scenario("escaping", async () => {
    const rs = ROWS(); rs[0].label = EVIL; rs[5].label = EVIL; rs.push(m("a/bad", EVIL, { downloaded: false, download_error: EVIL }));
    const st = state(); st.result.recommended.label = EVIL; st.result.wont = [{ id: "a/slow", label: EVIL, reason: EVIL }]; st.result.notes = [EVIL]; st.limits.note = EVIL;
    st.result.alternatives[0].primary.downloaded = st.result.alternatives[0].downloaded = false; st.result.alternatives[0].why = EVIL;
    const { w, card, hf, more } = await open({ "/api/models": menu(rs), "/api/advisor/state": st });
    w.__click(more()); await settle(w);
    T.check("nothing from the server becomes markup", card().querySelectorAll("img").length === 0 && hf().querySelectorAll("img").length === 0 && card().textContent.indexOf(EVIL) >= 0 && hf().textContent.indexOf(EVIL) >= 0);
  });

  T.done();
})().catch((e) => { T.check("suite ran", false, String(e && e.stack || e)); T.done(); });
