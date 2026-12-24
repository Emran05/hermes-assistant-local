// Reaudit 2026-12-21, key "cards-b" — the Settings cards Watchtower, Memory,
// You-Model, "What I know about you", Vitals, Tool / Prompt budget, Dictation.
//
//   fail-settings-4  a refused schedule save left the refused time on screen
//   fail-settings-6  a card whose first read failed never read again
//   fail-settings-7  the memory card drew default switches as stored values
//   fail-settings-9  a refused edit threw the typed text away
//   code-cards-0     a pinned fact's "Pinned" button was invisible
//   code-cards-1     the Tool budget's off switch had no visible track or knob
//   code-cards-2     any failed Add cleared what had been typed
//
// The REAL index.html and aux_*.js run on the mini DOM; every request is
// answered by a route table.
"use strict";
const fs = require("fs"), path = require("path");
const { bootDashboard, computedValue, harness } = require("./_a11y_dom.js");
const T = harness("reaudit cards-b");
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const src = (f) => fs.readFileSync(path.join(REPO, "dashboard", f), "utf8");
const css = (w, el, p, pseudo) => { const r = computedValue(w, el, p, pseudo || null, { width: 1440 }); return r ? r.value : "(unset)"; };
const settle = async (w) => { for (let i = 0; i < 5; i++) await w.__tick(); };
const fail = (status, error, extra) => ({ __status: status, body: Object.assign({ ok: false, error: error }, extra || {}) });

const DEAD = { __reject: "network down" };
const WT = {
  ok: true, rules: [{ id: "r1", type: "system_metric", label: "RAM high", enabled: true, cooldown_min: 30 }],
  stats: {}, brief: { enabled: true, hour: 8, minute: 0 }, quiet_hours: { start: "22:00", end: "07:00" },
  daily_cap: 20, midday: { enabled: true, hour: 15, minute: 0 }, evening: { enabled: true, hour: 18, minute: 0 },
  breaking: { enabled: true, override_quiet: true, daily_cap: 5 }, master: { briefings: true, news: true },
  web_research: { enabled: false }, config_error: "",
  recent: [{ ts: 1766300000, label: "RAM high", text: "RAM high\n92%", reaction: "noise" }]
};
const FACT = { id: 7, text: "Drinks tea", kind: "fact", source: "user", last_used_ts: 0, uses: 0, pinned: true, archived: false, in_snapshot: false, review: false };
const FACTS = { ok: true, facts: [FACT, Object.assign({}, FACT, { id: 8, text: "Runs on Sundays", pinned: false })],
  stats: { live: 2, review: 0, pinned: 1, in_snapshot: 0, archived: 0 },
  settings: { enabled: false, budget_chars: 300, episodic: false }, budget_choices: [0, 300, 600, 1200] };
const TB = { ok: true, installed: true, enabled_in_config: true, restart_required: false,
  settings: { enabled: false, max_chars: 24000, spill: false }, est_tokens: 6667, pct_window: 10.2,
  choices: [{ chars: 24000, est_tokens: 6667, pct_window: 10.2 }], stats: { today: { calls: 0 }, last: null }, observed: true };
const PB = { ok: true, profile: "full", current: { est_tokens: 18000, est_seconds: 22.9 }, prompt_size: {}, toolsets: [], lean_profile: [], focused_profile: [] };
const DC = { ok: true, running: true, install: { built: true }, status: {}, today: { mean_ms: 1200 }, recent: [],
  settings: { cleanup: "rules", keep_history: false, dictionary: {}, app_styles: {} } };

(async function main() {
  const posts = [];
  // one switchable answer per route
  const now = { wt: WT, facts: FACTS, tool: TB, prompt: PB, dict: DC, preview: { ok: true, block: "" }, vitals: DEAD, post: null };
  const route = (k, url) => function (u, init) {
    if (init.method === "POST") {
      const b = JSON.parse(init.body); posts.push([url, b]);
      return typeof now.post === "function" ? now.post(b, url) : (now.post || { ok: true });
    }
    return now[k];
  };
  const w = await bootDashboard({
    aux: ["aux_settings_shell.js", "aux_watchtower.js", "aux_memlayer.js", "aux_toolbudget.js", "aux_promptbudget.js", "aux_dictation.js", "aux_metrics.js"],
    routes: {
      "/api/watchtower": route("wt", "wt"), "/api/memory/facts": route("facts", "add"),
      "/api/memory/facts/update": route("facts", "update"), "/api/memory/layer": route("facts", "layer"),
      "/api/memory/preview": route("preview", "preview"), "/api/tool/budget": route("tool", "tool"),
      "/api/prompt/budget": route("prompt", "prompt"), "/api/dictation": route("dict", "dict"),
      "/api/dictation/settings": route("dict", "dictset"), "/api/metrics": function () { return now.vitals; }, "/api/brief/preview": fail(500, "RuntimeError: boom")
    }
  });
  const d = w.document, $ = (s) => d.querySelector(s);
  w.confirm = () => true;
  const fire = (el, type, init) => el.dispatchEvent(new w.Event(type, Object.assign({ bubbles: true }, init || {})));

  // ---- fail-settings-6: a failed read says so, offers Retry, is read again --
  now.facts = now.tool = now.prompt = now.dict = DEAD;
  w.__run("setView('mind')"); await settle(w);
  const CARDS = [["mind-extra-memlayer", "facts", FACTS, "", "your facts"], ["mind-extra-toolbudget", "tool", TB, "Long tool results", "this setting"],
    ["mind-extra-promptbudget", "prompt", PB, "Tools it can use", "this setting"], ["mind-extra-dictation", "dict", DC, "Dictation", "the dictation settings"]];
  await w.mindExtras(); await settle(w);
  // a card that is a row says its name first, and has no wrapper of its own
  const words = (el) => Array.from(el.children).filter((c) => c.tagName !== "STYLE").map((c) => c.textContent).join("");
  for (const [id, key, good, name, noun] of CARDS) {
    const body = () => d.getElementById(id).querySelector(".body") || d.getElementById(id);
    const said = () => (body().className === "body" ? body().textContent : words(body()));
    const na = key === "facts" ? "" : ": not available";   // the facts card names what did not load, and no more
    w.settingsShow(key === "facts" ? "sec-memory" : key === "dict" ? "sec-dictation" : "sec-models"); await settle(w);
    T.check(id + ": a failed first read is one line and Retry",
      said() === name + "Could not load " + noun + ": the dashboard did not answerRetry", said());
    T.check(id + ": nothing is drawn from a guess (no field, switch or figure)", body().querySelectorAll("input,select,textarea,[role=switch]").length === 0);
    now[key] = fail(500, "OperationalError: database is locked");
    body().querySelector('[data-act="retry"]').click(); await settle(w);
    T.check(id + ": Retry reads again; an exception name never reaches the owner",
      said() === name + "Could not load " + noun + na + "Retry", said());
    T.check(id + ": focus stays on Retry", d.activeElement === body().querySelector('[data-act="retry"]'));
    // server.py's own 500 has an error text and no ok:false
    now[key] = { __status: 500, body: { error: "internal: PermissionError: [Errno 13]" } };
    body().querySelector('[data-act="retry"]').click(); await settle(w);
    T.check(id + ": a 500 without ok:false is a failure too, not an empty card",
      said() === name + "Could not load " + noun + na + "Retry", said());
    now[key] = good;
  }
  await w.mindExtras(); await settle(w);
  for (const [id, , , ] of CARDS)
    T.check(id + ": the next Settings visit reads again and the card recovers",
      !d.getElementById(id).querySelector('[data-act="retry"]') && d.getElementById(id).querySelectorAll("input,[role=radio]").length > 0);

  // ---- fail-settings-7: stored values only; a later failure keeps the data --
  const ml = () => d.getElementById("mind-extra-memlayer");
  T.check("memory: the switches show the stored (off) values", !ml().querySelector('[data-ml="enabled"]').checked && !ml().querySelector('[data-ml="episodic"]').checked);
  T.check("memory: they are the shared switch at the row's end", ml().querySelectorAll('label.mlset>input.sw[type="checkbox"][data-ml]').length === 2);
  now.facts = DEAD; await w.hermesMemLayer.refresh(); await settle(w);
  T.check("memory: a later failed read keeps the list, with the failure first",
    ml().querySelectorAll("li[data-id]").length === 2 && /^Could not load your facts/.test(ml().querySelector(".body").textContent));
  now.facts = FACTS; await w.hermesMemLayer.refresh(); await settle(w);
  T.check("memory: ...and goes once it reads", !ml().querySelector(".mlfail"));

  w.settingsShow("sec-memory"); await settle(w);
  // ---- code-cards-0 --------------------------------------------------------
  const btn = (id, act) => ml().querySelector('li[data-id="' + id + '"] button[data-act="' + act + '"]');
  T.check("memory: Pinned is visible at rest, the other row actions are not",
    css(w, btn(7, "pin"), "opacity") === "1" && css(w, btn(7, "edit"), "opacity") === "0" && css(w, btn(8, "pin"), "opacity") === "0",
    [css(w, btn(7, "pin"), "opacity"), css(w, btn(7, "edit"), "opacity")]);

  // ---- code-cards-2: Add ---------------------------------------------------
  async function add(text, answer) {
    now.post = answer;
    const ta = ml().querySelector("[data-add-text]"); ta.value = text; fire(ta, "input");
    const k = ml().querySelector("[data-add-kind]"); k.value = "project"; fire(k, "change");
    ml().querySelector('[data-act="add-save"]').click(); await settle(w);
    const e = ml().querySelector(".mladd .mlerr");
    return { text: ml().querySelector("[data-add-text]").value, kind: ml().querySelector("[data-add-kind]").value,
      err: e ? e.textContent : "", focus: d.activeElement === ml().querySelector("[data-add-text]"),
      state: JSON.stringify([w.hermesMemLayer.state.addDraft, w.hermesMemLayer.state.err]) };
  }
  const PIN = "12 pinned facts is the limit — unpin one first", CRED = "that looks like a credential — not storing it";
  for (const [name, ans] of [["no answer", DEAD], ["a busy store", fail(500, "The memory store is busy; try again.")],
    ["the pin limit", fail(400, PIN)], ["a store that is down", fail(503, "OperationalError: disk I/O error")]]) {
    const r = await add("Lives in Oslo", ans);
    T.check("Add, " + name + ": text, kind and focus stay, the reason is under the row",
      r.text === "Lives in Oslo" && r.kind === "project" && r.focus && /^Not added: /.test(r.err), r);
  }
  for (const [name, ans] of [["refused as a credential", fail(400, CRED, { refused: true })],
    ["the check could not run", fail(503, "secret scrubber unavailable", { refused: true })],
    ["an older server without the flag", fail(400, CRED)], ["a refusal nobody can place", fail(400, "no")]]) {
    const r = await add("my password is hunter2", ans);
    T.check("Add, " + name + ": the text leaves the field and the state",
      r.text === "" && r.state.indexOf("hunter2") < 0 && ml().textContent.indexOf("hunter2") < 0 && r.err !== "", r);
  }
  T.check("the credential refusal keeps the server's words exactly", (await add("k", fail(400, CRED, { refused: true }))).err === CRED);

  // ---- fail-settings-9: Edit ----------------------------------------------
  const ed = () => ml().querySelector('li[data-id="8"] [data-edit-text]');
  btn(8, "edit").click();
  ed().value = "Runs on Saturdays"; fire(ed(), "input");
  now.post = DEAD; btn(8, "save").click(); await settle(w);
  T.check("Edit, no answer: the editor is open with what was typed, the reason under it",
    !!ed() && ed().value === "Runs on Saturdays" && /^Not saved: the dashboard did not answer$/.test((ml().querySelector(".mledit .mlerr") || {}).textContent || ""));
  T.check("...and focus is back in it", d.activeElement === ed());
  const flt = ml().querySelector("[data-ml-filter]"); flt.value = "Runs"; fire(flt, "input");
  T.check("...a repaint of the list keeps it too", ed().value === "Runs on Saturdays");
  now.post = fail(400, CRED, { refused: true }); ed().value = "token hunter2"; fire(ed(), "input");
  btn(8, "save").click(); await settle(w);
  T.check("Edit, refused as a credential: the typed text is dropped and the row says why",
    !ed() && JSON.stringify(w.hermesMemLayer.state).indexOf("hunter2") < 0 && ml().querySelector('li[data-id="8"]>.mlerr').textContent === CRED);
  btn(8, "edit").click(); now.post = { ok: true, stats: FACTS.stats }; btn(8, "save").click(); await settle(w);
  T.check("Edit, saved: the editor closes and no reason is left", !ed() && !ml().querySelector(".mlerr"));

  // ---- fail-settings-8: the preview ---------------------------------------
  const pv = async (ans) => { now.preview = ans; await w.hermesMemLayer.runPreview("tea", true); await settle(w); return ml().querySelector("[data-ml-prevout]").textContent; };
  T.check("preview: no answer is not 'nothing would be injected'", await pv(DEAD) === "Could not build the preview: the dashboard did not answer");
  T.check("preview: a store that is down says nothing is injected", /not available\. Nothing is injected while the store is unavailable\.$/.test(await pv(fail(503, "OperationalError: x"))));
  T.check("preview: an empty block still says so", /^Nothing would be injected/.test(await pv({ ok: true, block: "" })));

  // ---- code-cards-1: the tool budget's switch, off --------------------------
  const sw = d.getElementById("mind-extra-toolbudget").querySelector('.tbsw[aria-checked="false"]');
  const TRACK = "color-mix(in srgb,var(--ink) 20%,transparent)";
  d.documentElement.setAttribute("data-theme", "dark");
  T.check("tool budget: the off switch has a track and a knob", css(w, sw, "background") === TRACK &&
    css(w, sw, "background", "::after") === "color-mix(in srgb,var(--ink) 72%,var(--glass))", [css(w, sw, "background"), css(w, sw, "background", "::after")]);
  T.check("tool budget: hover never repaints it with a hairline", !/tbsw:hover\{background:var\(--hairline\)/.test(w.hermesToolBudget.CSS()));
  d.documentElement.setAttribute("data-theme", "light");
  T.check("tool budget: the light knob is white", css(w, sw, "background", "::after") === "#fff");
  d.documentElement.setAttribute("data-theme", "dark");
  T.check("tool budget: the size in use is marked in words, in the figures too", /24k chars<\/b> <i>chosen, switched off<\/i>/.test(w.hermesToolBudget.cardHTML({ data: TB })));

  // ---- fail-settings-4: the Watchtower's typed values ----------------------
  await w.watchtowerPanel(); await settle(w);
  const wt = () => d.getElementById("mind-extra-watchtower");
  const f = (id) => wt().querySelector("#" + id);
  const rowErr = (id) => { let r = f(id); while (r && !r.classList.contains("wt-ctl")) r = r.parentNode; const e = r.querySelector(".wt-rowerr"); return e ? e.textContent : ""; };
  const type = async (id, v, ans) => { now.post = ans; f(id).value = v; fire(f(id), "input"); f(id).dispatchEvent(new w.Event("blur")); await settle(w); };
  T.check("the five times are time fields", ["wt-brief-time", "wt-mid-time", "wt-eve-time", "wt-qh-start", "wt-qh-end"].every((i) => f(i).getAttribute("type") === "time"));
  for (const [name, ans, why] of [["ok:false", fail(200, "watchtower.json is unreadable; nothing was saved"), "watchtower.json is unreadable; nothing was saved"],
    ["503", fail(503, "watchtower.json is unreadable; nothing was saved"), "watchtower.json is unreadable; nothing was saved"],
    ["500 with a raw exception", fail(500, "internal: PermissionError: [Errno 13]"), "the dashboard hit an error"], ["an exception name behind words", fail(500, "could not save: OSError"), "the dashboard hit an error"], ["no answer", DEAD, "the dashboard did not answer"]]) {
    for (const [id, bad, stored] of [["wt-brief-time", "09:15", "08:00"], ["wt-mid-time", "12:00", "15:00"], ["wt-eve-time", "20:30", "18:00"], ["wt-cap", "50", "20"]]) {
      await type(id, bad, ans);
      T.check(id + ", " + name + ": back to the stored value, with the reason in its row", f(id).value === stored && rowErr(id) === "Not saved: " + why, [f(id).value, rowErr(id)]);
    }
  }
  w.__flushTimers(3);
  T.check("the reason has no timer: it stays", rowErr("wt-brief-time") !== "");
  fire(f("wt-brief-time"), "input");
  T.check("...until the next edit", rowErr("wt-brief-time") === "");
  f("wt-qh-start").value = "23:00"; await type("wt-qh-end", "06:00", DEAD);
  T.check("quiet hours: one POST, so both ends go back", f("wt-qh-start").value === "22:00" && f("wt-qh-end").value === "07:00" && /^Not saved/.test(rowErr("wt-qh-end")));
  await type("wt-eve-time", "06:00", { ok: true, evening: { hour: 16, minute: 0 } });
  T.check("a clamp is not a failure: the stored time, said on a 12-hour clock", f("wt-eve-time").value === "16:00" && /saved as 4:00 PM$/.test(rowErr("wt-eve-time")), rowErr("wt-eve-time"));
  await type("wt-eve-time", "21:00", DEAD);
  T.check("...and it is the value a later refusal goes back to", f("wt-eve-time").value === "16:00");
  posts.length = 0;
  await type("wt-brief-time", "08:00", { ok: true }); await type("wt-brief-time", "", { ok: true });
  T.check("unchanged or empty sends nothing; empty shows the stored time again", posts.length === 0 && f("wt-brief-time").value === "08:00", posts);
  now.post = { ok: true, brief: { hour: 9, minute: 5 } }; f("wt-brief-time").value = "09:05";
  f("wt-brief-time").dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true })); f("wt-brief-time").dispatchEvent(new w.Event("blur")); await settle(w);
  T.check("Enter saves, and the blur after it does not save again", posts.length === 1 && posts[0][1].hour === 9 && posts[0][1].minute === 5, posts);

  // ---- fail-settings-11 ----------------------------------------------------
  const card0 = wt();
  now.post = fail(503, "watchtower.json is unreadable; nothing was saved");
  const said = () => { const e = wt().querySelector(".wt-row .wt-rowerr"); return e ? e.textContent : ""; };
  wt().querySelector("[data-mute]").click(); await settle(w);
  T.check("a refused Mute says so and does not redraw the card", wt() === card0 && /^Not muted: watchtower\.json/.test(said()), said());
  now.post = DEAD; wt().querySelector("[data-del]").click(); await settle(w);
  T.check("a Delete nobody answered says so", wt() === card0 && said() === "Not deleted: the dashboard did not answer", said());
  const use = wt().querySelector('[data-react="useful"]'), noise = wt().querySelector('[data-react="noise"]');
  use.click(); await settle(w);
  T.check("a refused reaction goes back to the one that is stored", !use.classList.contains("on-useful") && noise.classList.contains("on-noise") &&
    /^Not recorded: /.test(wt().querySelector(".wt-fire .wt-rowerr").textContent));
  f("wt-preview-brief").click(); await settle(w);
  T.check("a failed brief preview says so instead of empty sections", f("wt-preview").textContent === "Could not build the preview: not available", f("wt-preview").textContent);

  // ---- fail-settings-16: dictation -----------------------------------------
  const dc = () => d.getElementById("mind-extra-dictation");
  const keep = async (ans, read) => { now.post = ans; now.dict = read || DC; const k = dc().querySelector("[data-keep]"); k.checked = true; fire(k, "change"); await settle(w); const e = dc().querySelector(".dcerr"); return e ? e.textContent : ""; };
  T.check("dictation: the server's reason is given", await keep(fail(400, "keep_history must be true or false")) === "Not saved: keep_history must be true or false");
  T.check("...and the switch is back to the stored value", !dc().querySelector("[data-keep]").checked && dc().querySelector("[data-keep]").classList.contains("sw"));
  T.check("dictation: no answer reads as that", await keep(DEAD) === "Not saved: the dashboard did not answer");
  T.check("dictation: saved, but the re-read failed: not a failed save, and the switch shows what was stored",
    await keep({ ok: true }, DEAD) === "" && dc().querySelector("[data-keep]").checked);

  // ---- Vitals: the first failed read, and the 24h/7d switch ----------------
  w.settingsShow("sec-insights"); await w.vitalsRefresh(); await settle(w);
  const vt = () => d.getElementById("vitals-card");
  T.check("vitals: a failed first read draws no figure and offers Retry", !vt().querySelector(".vt-tile,.vt-skel") &&
    vt().querySelector("#vt-note").textContent === "Could not load vitals: the dashboard did not answerRetry", vt().textContent);
  now.vitals = { __status: 500, body: { error: "internal: KeyError: 'n'" } };
  vt().querySelector("#vt-note button").click(); await settle(w);
  T.check("vitals: a 500 says so without the exception name", /^Could not load vitals: not available/.test(vt().querySelector("#vt-note").textContent), vt().querySelector("#vt-note").textContent);
  now.vitals = { ok: true, turns: { n: 2, ttft: { p50: 900, p95: 1400 } } };
  vt().querySelector("#vt-note button").click(); await settle(w);
  T.check("vitals: ...and the figures come back", vt().querySelectorAll(".vt-tile").length > 0 && vt().querySelector("#vt-note").hidden);
  const seg = vt().querySelectorAll("#vt-seg b"), pressed = () => Array.from(vt().querySelectorAll("#vt-seg b")).map((b) => b.getAttribute("aria-pressed")).join();
  T.check("vitals: the range is a named group of two Tab stops with a pressed state", vt().querySelector("#vt-seg").getAttribute("role") === "group" &&
    seg.length === 2 && Array.from(seg).every((b) => b.getAttribute("role") === "button" && b.tabIndex === 0) && pressed() === "true,false", pressed());
  seg[1].dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true, repeat: true })); await settle(w);
  T.check("vitals: a held Enter does nothing", pressed() === "true,false");
  seg[1].dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await settle(w);
  T.check("vitals: Enter switches the range", pressed() === "false,true", pressed());

  // ---- code-cards-3: an open editor's Save and Cancel are not row actions ---
  const rule = (f0, sel) => { const m = src(f0).match(new RegExp("[^\\n]*" + sel + "[^\\n]*\\{opacity:0[;}][^\\n]*", "g")); return m || []; };
  for (const [f0, cls] of [["aux_memory.js", "mem-iconbtn"], ["aux_youmodel.js", "ym-ib"]]) {
    const r = rule(f0, "\\." + cls);
    T.check(f0 + ": only named resting actions are hidden until hover", r.length === 1 &&
      r[0].split("{")[0].split(",").every((s) => /\[data-(edit|rm|pedit|pdel)\]/.test(s)), r);
  }

  T.check("no page error", w.__errors.filter((e) => !/network down/.test(String(e))).length === 0, w.__errors.map(String));
  T.done();
})().catch(function (e) { console.log("  FAIL crashed: " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
