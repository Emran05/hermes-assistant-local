// Settings re-audit 2026-12-21, key "memory" — the three cards of Settings › Memory.
//
//   What it remembers (aux_memory.js): the answer to a press stands beside it, a
//     double-click acts once, typed text outlives a tab, the Hub and a refusal,
//     the core files can be created, nothing is called unsaved that is on disk,
//     and a save that waits for the owner keeps its question on screen
//   Your model (aux_youmodel.js): the same double-click, draft and in-flight
//     rules, Enter in the person fields, a hint that does not repeat its heading
//   What I know about you (aux_memlayer.js): one act per double-click, one add per
//     press, true figures while injection is off, the right busy label
//
// The REAL index.html, expand.js and aux_*.js on the mini DOM, over a small
// memory store that answers like aux_memory.py (etags, core files want `entries`).
"use strict";
const { bootDashboard, computedValue, harness } = require("./_a11y_dom.js");
const T = harness("settings memory");
const settle = async (w) => { for (let i = 0; i < 8; i++) await w.__tick(); };
const fail = (status, error, extra) => ({ __status: status, body: Object.assign({ ok: false, error: error }, extra || {}) });
const DEAD = { __reject: "network down" };
const copy = (x) => JSON.parse(JSON.stringify(x));
const css = (w, el, p) => { const r = el && computedValue(w, el, p, null, { width: 1440 }); return r ? r.value : "(unset)"; };
const CORE = { "USER.md": 1, "MEMORY.md": 1 };

// one page with its own store
async function boot(files, more) {
  const st = Object.assign({ files: {}, trash: [], posts: [], say: {}, wait: null, n: 0 }, more || {});
  const put = (name, v, by) => { st.files[name] = { v: v, etag: "e" + (++st.n), by: by || "agent" }; };
  for (const k of Object.keys(files)) put(k, files[k], (more && more.by || {})[k]);
  const text = (f) => Array.isArray(f.v) ? f.v.join("\n§\n") : f.v;
  const read = (name) => { const f = st.files[name]; if (!f) return fail(404, "missing");
    const o = { ok: true, name: name, kind: CORE[name] ? "entries" : "freeform", content: text(f), etag: f.etag, size: text(f).length, mtime: 1, last_writer: f.by, last_writer_at: 1 };
    if (CORE[name]) { o.entries = copy(f.v); o.char_used = text(f).length; o.char_limit = 1375; } return o; };
  const answer = (op, body) => {                 // st.say[op]: a mocked answer, or a function of the body
    const s = st.say[op]; return typeof s === "function" ? s(body) : s;
  };
  const write = (op, fn) => async (u, init) => {
    const body = JSON.parse(init.body); st.posts.push([op, body]);
    if (st.wait) await st.wait;
    const said = answer(op, body); if (said) return said;
    return fn(body);
  };
  const save = (b) => { const f = st.files[b.name]; if (!f) return fail(404, "missing");
    if (CORE[b.name] && !Array.isArray(b.entries)) return fail(400, "bad_entries");
    if (b.base_etag !== f.etag) return fail(409, "conflict", { current: read(b.name) });
    put(b.name, CORE[b.name] ? b.entries : b.content, "user");
    const r = read(b.name); return { ok: true, etag: r.etag, mtime: 2, size: r.size, char_used: r.char_used }; };
  const create = (b) => { if (st.files[b.name]) return fail(409, "exists");
    if (CORE[b.name] && !Array.isArray(b.entries)) return fail(400, "bad_entries");
    put(b.name, CORE[b.name] ? b.entries : b.content, "user"); return { ok: true, file: { name: b.name } }; };
  const YMF = [["GOALS.md", "Goals", "Goals — explicit objectives with a time horizon"], ["NOW.md", "Now", "What you are working on"]];
  const model = () => ({ ok: true, filled: 1, total: 2, empty: !!st.empty, people: Object.keys(st.files).filter((n) => /^people\//.test(n)).map((n) => ({
      name: n, slug: n.slice(7, -3), content: text(st.files[n]), preview: text(st.files[n]), etag: st.files[n].etag, mtime: 1 })),
    files: YMF.map((f) => ({ name: f[0], label: f[1], hint: f[2], exists: !!st.files[f[0]], etag: (st.files[f[0]] || {}).etag, char_used: 1, char_budget: 4000,
      entries: st.files[f[0]] ? text(st.files[f[0]]).split("\n§\n").filter(Boolean) : [] })) });
  const w = await bootDashboard({
    aux: ["expand.js", "aux_settings_shell.js", "aux_watchtower.js", "aux_memory.js", "aux_youmodel.js", "aux_memlayer.js"],
    routes: {
      "/api/memory/list": () => st.say.list || { ok: true, trash: copy(st.trash), limits: { max_file_bytes: 131072 },
        files: Object.keys(st.files).filter((n) => !/^people\//.test(n)).map((n) => ({ name: n, last_writer: st.files[n].by })) },
      "/api/memory/file": async (u) => { const n = decodeURIComponent(/name=([^&]+)/.exec(u)[1]); if (st.slow && st.slow[n]) await st.slow[n]; return st.say.file || read(n); },
      "/api/memory/save": write("save", save), "/api/memory/create": write("create", create),
      "/api/memory/delete": write("delete", (b) => { delete st.files[b.name]; return { ok: true }; }),
      "/api/memory/restore": write("restore", (b) => { const t = st.trash.splice(st.trash.findIndex((x) => x.trash_name === b.trash_name), 1)[0]; put(t.orig, "back", "user"); return { ok: true, name: t.orig }; }),
      "/api/youmodel": () => st.say.ym || model(),
      "/api/youmodel/add": write("add", (b) => { const f = st.files[b.file]; put(b.file, (f ? text(f) + "\n§\n" : "") + b.text, "user"); return { ok: true }; }),
      "/api/youmodel/seed": write("seed", () => { YMF.forEach((f) => { if (!st.files[f[0]]) put(f[0], "<!-- x -->", "user"); }); return { ok: true }; }),
      "/api/memory/facts": async (u, init) => {
        if ((init || {}).method !== "POST") return st.say.facts || { ok: true, facts: copy(st.facts || []), stats: { live: 2, review: (st.facts || []).filter((f) => f.review).length, pinned: 0, in_snapshot: 0, archived: 0 },
          settings: st.settings || { enabled: true, budget_chars: 600, episodic: true }, budget_choices: [0, 300, 600, 1200] };
        return write("fact", (b) => { st.facts.push({ id: st.facts.length + 1, text: b.text, kind: b.kind }); return { ok: true }; })(u, init); },
      "/api/memory/facts/update": write("update", (b) => { (st.facts || []).forEach((f) => { if (b.approve_all || f.id === b.id) {
        if (b.approve || b.approve_all) f.review = false; if ("archived" in b) f.archived = b.archived; } }); return { ok: true }; }),
      "/api/memory/facts/import": write("import", () => ({ ok: true, added: 0 })),
      "/api/memory/layer": write("layer", (b) => { st.settings = Object.assign({ enabled: true, budget_chars: 600, episodic: true }, st.settings, b); return { ok: true, settings: st.settings }; }),
      "/api/memory/preview": () => st.say.preview || { ok: true, block: "[memory] likes tea", chars: 18, tokens: 5, fact_count: 1, enabled: !(st.settings && st.settings.enabled === false) }
    }
  });
  const d = w.document, id = (x) => d.getElementById(x), $ = (s) => d.querySelector(s), $$ = (s) => Array.prototype.slice.call(d.querySelectorAll(s));
  w.confirm = () => true;
  w.__run("window.__sent = []; openChat = function () {}; sendMsg = function (t) { window.__sent.push(t); };");
  const p = {
    w: w, d: d, st: st, id: id, $: $, $$: $$, put: put,
    settle: () => settle(w),
    enter: async (el) => { el.focus(); w.__key(el, "Enter"); await settle(w); },
    type: (el, v) => { el.focus(); el.value = v; el.dispatchEvent(new w.Event("input", { bubbles: true })); },
    click: async (el, detail) => { el.focus(); w.__click(el, { detail: detail || 1 }); await settle(w); },
    // a double-click: the second click lands on what is under the pointer by then
    dbl: async (sel, under) => { await p.click($(sel)); const b = $(under || sel); if (b) { w.__click(b, { detail: 2 }); await settle(w); } },
    say: () => id("mem-say"), said: () => id("mem-say") ? id("mem-say").textContent : "",
    after: () => id("mem-say") && id("mem-say").previousElementSibling,
    rows: () => $$("#mem-rows .mem-row .t").map((t) => t.textContent).join("|"),
    saves: (op) => st.posts.filter((x) => x[0] === (op || "save")),
    hold: () => { let go; st.wait = new Promise((r) => { go = r; }); return async () => { st.wait = null; go(); await settle(w); }; },
    poll: async () => { for (const t of w.__intervals.filter((x) => x.ms === 15000)) await t.fn(); await settle(w); },
    open: (n) => p.click($('#mem-strip [data-open="' + n + '"]')),
    away: async () => { w.__run("setView('hub')"); await settle(w); w.__run("setView('mind')"); await settle(w); await w.mindExtras(); await settle(w); w.settingsShow("sec-memory"); await settle(w); }
  };
  w.__run("setView('mind')"); await settle(w); await w.mindExtras(); await settle(w); w.settingsShow("sec-memory"); await settle(w);
  await w.youModelPanel(); await settle(w);
  return p;
}
const FOUR = ["likes tea", "lives in Paris", "plays chess", "runs on Sundays"];
async function part(name, fn) {
  console.log("\n" + name);
  try { await fn(); } catch (e) { T.check(name + ": ran to the end", false, String(e && e.stack || e).slice(0, 400)); }
}

(async function main() {
  await part("memory-0: the answer stands beside the control", async () => {
    const p = await boot({ "USER.md": FOUR, "notes.md": "hello" });
    const add = () => p.id("mem-add"), row = (i) => p.$('.mem-row[data-i="' + i + '"]'), composer = () => add().closest(".mem-composer");
    p.st.say.save = fail(500, "disk full");
    p.type(add(), "bakes bread"); await p.enter(add());
    T.check("a refused add says so right under the add row, as an alert",
      p.said() === "Not saved: disk full." && p.after() === composer() && p.say().getAttribute("role") === "alert" && p.id("mem-banner").textContent === "", [p.said(), p.id("mem-banner").textContent]);
    p.type(add(), ""); await p.click(p.$('[data-rm="2"]'));
    T.check("a refused Remove says so under the fact it was about", p.said() === "Not saved: disk full." && p.after() === row(2) && p.rows() === FOUR.join("|"), [p.said(), p.rows()]);
    await p.click(p.$('[data-edit="1"]')); p.type(row(1).querySelector("input"), "lives in Oslo"); await p.enter(row(1).querySelector("input"));
    T.check("a refused edit says so under its own row", p.after() === row(1) && row(1).querySelector("input").value === "lives in Oslo", p.said());
    p.w.__key(row(1).querySelector("input"), "Escape"); await p.settle();
    T.check("...and the sentence goes with the editor", !p.say());

    p.st.say.save = null; p.put("USER.md", ["Hermes wrote this"].concat(FOUR));
    p.type(add(), "bakes bread"); await p.enter(add());
    T.check("a conflict and both its buttons stand under the add row", p.after() === composer() && !!p.say().querySelector("#mem-loadtheirs") && !!p.say().querySelector("#mem-keepmine") &&
      p.say().getAttribute("role") === "alert", p.said());
    const n = p.st.posts.length;
    p.type(add(), "another one"); await p.enter(add());
    T.check("...another fact waits in the field until it is answered", p.st.posts.length === n && add().value === "another one" && p.say().contains(p.d.activeElement), [p.st.posts.length - n, add().value]);
    p.type(add(), "");
    await p.click(p.id("mem-loadtheirs"));
    T.check("...Load theirs shows theirs, and the fact is in the field", /^Hermes wrote this\|/.test(p.rows()) && !/bakes bread/.test(p.rows()) && add().value === "bakes bread" && p.d.activeElement === add(), [p.rows(), add().value]);
    await p.enter(add());
    T.check("...one Enter stores both", p.st.files["USER.md"].v.join("|") === ["Hermes wrote this"].concat(FOUR, "bakes bread").join("|"), p.st.files["USER.md"].v);

    p.st.say.save = fail(400, "over_limit", { char_used: 1402, char_limit: 1375 });
    await p.click(p.$('[data-edit="0"]')); p.type(row(0).querySelector("input"), "x"); await p.enter(row(0).querySelector("input"));
    T.check("over the limit: under the edited row", p.after() === row(0) && p.said() === "Not saved: 1,402 characters, over the 1,375 limit. Remove or shorten a fact.", p.said());
    p.w.__key(row(0).querySelector("input"), "Escape"); await p.settle();

    p.st.say.save = fail(404, "missing");
    p.type(add(), "back again"); await p.enter(add());
    T.check("a file gone on disk: the offer to re-create it is under the add row", p.after() === composer() && !!p.say().querySelector("#mem-recreate"), p.said());
    delete p.st.files["USER.md"]; p.st.say.save = null;
    await p.click(p.id("mem-recreate"));
    T.check("...and it is made with the facts (a core file is created from `entries`)", (p.st.files["USER.md"] || { v: [] }).v.slice(-1)[0] === "back again" && /back again/.test(p.rows()), p.st.posts.slice(-1));

    await p.open("notes.md");
    p.type(p.id("mem-ta"), "hello world"); p.st.say.save = DEAD; await p.click(p.id("mem-save"));
    T.check("free-form: under Save and Revert", p.said() === "Not saved: the dashboard did not answer." && p.after() === p.id("mem-ff-actions"), p.said());
    p.st.say.delete = fail(500, "internal: [Errno 13]"); await p.click(p.id("mem-del"));
    T.check("a refused Delete says so under Delete", p.said() === "Could not delete notes.md: the dashboard hit an error." && p.after() === p.$(".mem-danger"), p.said());
  });

  await part("memory-0: a refused Restore", async () => {
    const p = await boot({ "USER.md": FOUR }, { trash: [{ trash_name: "a.md.1700000000.md", orig: "a.md", deleted_at: 1, size: 1 }, { trash_name: "b.md.1700000000.md", orig: "b.md", deleted_at: 1, size: 1 }] });
    p.st.say.restore = fail(500, "disk full"); await p.click(p.$$("[data-restore]")[1]);
    T.check("it is said under that deleted file", p.said() === "Not restored: disk full." && p.after() === p.$$(".mem-trashrow")[1], p.said());
    p.st.say.restore = null; await p.dbl("[data-restore]");
    T.check("memory-1: a double-click on Restore restores one file", p.saves("restore").length === 2 && !!p.st.files["a.md"] && !p.st.files["b.md"], p.saves("restore").length);
  });

  await part("memory-1: a double-click acts once", async () => {
    const p = await boot({ "USER.md": FOUR, "GOALS.md": "Ship it\n§\nLearn Danish\n§\nRun a marathon", "people/ada.md": "Ada" });
    await p.dbl('[data-rm="1"]');
    T.check("Remove: one fact goes, not the one that moved up", p.saves().length === 1 && p.st.files["USER.md"].v.join("|") === "likes tea|plays chess|runs on Sundays", p.st.files["USER.md"].v);
    await p.click(p.$('[data-edit="1"]')); await p.dbl("[data-cancel]", '[data-rm="1"]');
    T.check("Cancel: the second click does not land on Remove", p.saves().length === 1, p.saves().length);
    await p.dbl('[data-edit="1"]', "[data-save]");
    T.check("Edit: the editor stays open", !!p.$('.mem-row[data-i="1"] input') && p.saves().length === 1);
    const g = '#mind-extra-youmodel [data-file="GOALS.md"] ';
    await p.dbl(g + '[data-i="1"] [data-rm]');
    T.check("a goal: one goes", p.saves().length === 2 && p.st.files["GOALS.md"].v === "Ship it\n§\nRun a marathon", p.st.files["GOALS.md"].v);
  });
  await part("memory-1: Cancel and Edit in your model", async () => {
    const p = await boot({ "GOALS.md": "Ship it\n§\nLearn Danish\n§\nRun a marathon", "people/ada.md": "Ada" });
    const g = '#mind-extra-youmodel [data-file="GOALS.md"] ';
    await p.click(p.$(g + '[data-i="0"] [data-edit]')); await p.dbl(g + "[data-cx]", g + '[data-i="0"] [data-rm]');
    T.check("a goal's Cancel removes nothing", p.saves().length === 0, p.saves().length);
    await p.dbl(g + '[data-i="0"] [data-edit]', g + "[data-sv]");
    T.check("a goal's Edit stays open", !!p.$(g + "[data-ed]") && p.saves().length === 0);
    let asked = 0; p.w.confirm = () => { asked++; return false; };
    await p.click(p.$("[data-pedit]")); await p.dbl("#ym-people [data-cx]", "[data-pdel]");
    T.check("a person card's Cancel does not ask to delete it", asked === 0, asked);
  });

  await part("memory-3: typed text is never thrown away", async () => {
    const p = await boot({ "USER.md": FOUR, "notes.md": "hello", "GOALS.md": "Ship it", "people/ada.md": "Ada" });
    const ta = () => p.id("mem-ta"), add = () => p.id("mem-add");
    await p.open("notes.md"); p.type(ta(), "hello, unsaved"); await p.open("USER.md");
    T.check("(the other file is open)", p.rows() === FOUR.join("|"));
    p.type(add(), "a new fact"); await p.open("notes.md");
    T.check("free-form text is there again after another tab, with Save", ta().value === "hello, unsaved" && p.id("mem-ff-actions").style.display === "flex", ta().value);
    await p.away();
    T.check("...and after the Hub", !!ta() && ta().value === "hello, unsaved", ta() && ta().value);
    await p.open("USER.md");
    T.check("the add field has its own text back", add().value === "a new fact", add().value);
    await p.click(p.$('[data-edit="1"]')); p.type(p.$('.mem-row[data-i="1"] input'), "lives in Oslo");
    p.put("USER.md", ["Hermes wrote this"].concat(FOUR));
    await p.away();
    T.check("an open editor comes back on its own fact, which moved down", !!p.$('.mem-row[data-i="2"] input') && p.$('.mem-row[data-i="2"] input').value === "lives in Oslo" && add().value === "a new fact", p.$("#mem-rows").textContent);
    p.put("USER.md", ["likes tea"]); await p.open("USER.md");
    T.check("...and when its fact is gone the text waits for the add field", !p.$(".mem-row input") && add().value === "a new fact", add().value);
    p.type(add(), "a new fact"); await p.enter(add());
    T.check("...which gives it back once the other is stored", add().value === "lives in Oslo" && p.st.files["USER.md"].v.join("|") === "likes tea|a new fact", [add().value, p.st.files["USER.md"].v]);

    p.put("notes.md", "Hermes changed it"); await p.open("notes.md");
    T.check("old text over a newer file: the conflict is shown, beside it", ta().value === "hello, unsaved" && !!p.id("mem-keepmine") && p.after() === p.id("mem-ff-actions"), p.said());
    await p.click(p.id("mem-save"));
    T.check("...and Save is refused, it never overwrites", p.st.files["notes.md"].v === "Hermes changed it" && !!p.id("mem-keepmine"), p.st.files["notes.md"].v);
    await p.click(p.id("mem-keepmine"));
    T.check("...Keep mine stores it", p.st.files["notes.md"].v === "hello, unsaved" && !p.say(), p.st.files["notes.md"].v);
    await p.away();
    T.check("stored text is no draft any more", p.id("mem-ff-actions").style.display === "none" && ta().value === "hello, unsaved");
    p.type(ta(), "x"); await p.click(p.id("mem-revert")); await p.away();
    T.check("nor is reverted text", ta().value === "hello, unsaved", ta().value);

  });
  await part("memory-3: your model", async () => {
    const p = await boot({ "GOALS.md": "Ship it", "people/ada.md": "Ada" }), g = '#mind-extra-youmodel [data-file="GOALS.md"] ';
    p.type(p.$(g + ".ym-add input"), "Buy a boat"); p.type(p.$(".ym-ppl .nm"), "Grace");
    await p.click(p.$(g + "[data-edit]")); p.type(p.$(g + "[data-ed]"), "Ship it now");
    await p.away(); await p.w.youModelPanel(); await p.settle();
    T.check("your model: both fields and the open editor are there after the Hub", p.$(g + ".ym-add input").value === "Buy a boat" && p.$(".ym-ppl .nm").value === "Grace" &&
      !!p.$(g + "[data-ed]") && p.$(g + "[data-ed]").value === "Ship it now", p.$(g + ".ym-add input").value);
  });

  await part("memory-3: a save that is still out when another tab opens", async () => {
    const p = await boot({ "USER.md": FOUR, "notes.md": "hello" });
    let go; p.st.wait = new Promise((r) => { go = r; }); p.st.say.save = fail(500, "disk full");
    p.type(p.id("mem-add"), "bakes bread"); await p.enter(p.id("mem-add")); await p.open("notes.md"); go(); p.st.wait = null; await p.settle();
    T.check("its refusal is said at the top, by file, and the open file is left alone", /^Core facts was not saved: disk full\.$/.test(p.id("mem-banner").textContent) && p.id("mem-ta").value === "hello", p.id("mem-banner").textContent);
    await p.open("USER.md");
    T.check("...and the fact is back in its own field", p.id("mem-add").value === "bakes bread" && p.rows() === FOUR.join("|"), p.id("mem-add").value);
  });

  await part("memory-10: failure words, and what is stored is not called unsaved", async () => {
    const p = await boot({ "USER.md": FOUR, "GOALS.md": "Ship it" });
    p.st.say.save = fail(500, "internal: [Errno 28] No space left on device");
    p.type(p.id("mem-add"), "bakes bread"); await p.enter(p.id("mem-add"));
    T.check("a server error on save", p.said() === "Not saved: the dashboard hit an error.", p.said());
    p.st.say.save = (b) => { p.put(b.name, b.entries, "user"); return DEAD; };     // stored, the answer lost
    await p.enter(p.id("mem-add"));
    T.check("stored although the answer was lost: no refusal, the field is empty", !p.say() && p.id("mem-add").value === "" && p.rows() === FOUR.concat("bakes bread").join("|"), [p.said(), p.id("mem-add").value]);
    p.st.say.add = fail(500, "internal: [Errno 13]");
    const f = p.$('[data-file="GOALS.md"] .ym-add input'); p.type(f, "Buy a boat"); await p.enter(f);
    T.check("your model: the same words", p.id("ym-err").textContent === "Not added: the dashboard hit an error.", p.id("ym-err").textContent);
    p.st.say.list = fail(500, "internal: KeyError"); p.w.renderMemoryPanel({}); await p.settle();
    T.check("a failed read is what did not load, and Retry", p.id("mem-banner").textContent === "Could not load your memory filesRetry", p.id("mem-banner").textContent);
    // the mini DOM's cascade has no :empty, so: both rows are really empty, and the page's sheet hides an empty one
    const sheet = p.$$("style").map((x) => x.textContent).join("\n");
    T.check("memory-19: no line is drawn for the empty file row and the empty trash", p.id("mem-strip").innerHTML === "" && p.id("mem-trash").innerHTML === "" &&
      /\.mem-trash:empty,\s*\.mem-strip:empty\s*\{display:none\}/.test(sheet), [p.id("mem-strip").innerHTML, p.id("mem-trash").innerHTML]);
  });

  await part("memory-12: nothing stored yet", async () => {
    const p = await boot({});
    T.check("the empty card has the add row it speaks of", !!p.id("mem-add") && /Add one now/.test(p.id("mem-detail").textContent));
    p.st.say.create = fail(500, "disk full"); p.type(p.id("mem-add"), "likes tea"); await p.enter(p.id("mem-add"));
    T.check("a refused first fact keeps its text, the reason under the row", p.id("mem-add").value === "likes tea" && p.said() === "Not saved: disk full.", p.said());
    p.st.say.create = null; await p.enter(p.id("mem-add"));
    T.check("the first fact makes USER.md", (p.st.files["USER.md"] || { v: [] }).v.join() === "likes tea" && p.rows() === "likes tea" && p.id("mem-add").value === "", p.st.files);
  });
  await part("memory-12: the other core file, and New file", async () => {
    const p = await boot({ "USER.md": FOUR });
    const b = p.$('[data-create="MEMORY.md"]');
    T.check("memory-22: the button for the missing file is a short verb", b.textContent === "Create agent notes" && !!b.title, b.textContent);
    await p.dbl('[data-create="MEMORY.md"]');
    T.check("Create agent notes works, once", Array.isArray((p.st.files["MEMORY.md"] || {}).v) && p.id("mem-banner").textContent === "" && !p.$('[data-create]'), p.id("mem-banner").textContent);
  });
  await part("memory-12: made by Hermes meanwhile, or by name", async () => {
    const r = await boot({ "notes.md": "hello" }); r.w.prompt = () => "USER"; await r.click(r.id("mem-new"));
    T.check("New file named USER works", !!r.st.files["USER.md"], r.id("mem-banner").textContent);
    const q = await boot({}); q.put("USER.md", ["Hermes was first"]);
    q.type(q.id("mem-add"), "likes tea"); await q.enter(q.id("mem-add"));
    T.check("Hermes made the file meanwhile: the fact is added to its list", q.st.files["USER.md"].v.join("|") === "Hermes was first|likes tea", q.st.files["USER.md"].v);
  });

  // A save that waits for an answer blocks every other change, so what it waits
  // for must never leave the screen (found by the check after the first round).
  const HERS = "Hermes wrote this";
  await part("a refused save keeps its question: the poll", async () => {
    const p = await boot({ "USER.md": FOUR }), row = (i) => p.$('.mem-row[data-i="' + i + '"]');
    p.put("USER.md", FOUR.concat(HERS)); await p.click(p.$('[data-rm="1"]'));
    T.check("(a Remove over a newer file asks, under its row)", !!p.id("mem-keepmine") && p.after() === row(1) && p.saves().length === 1, p.said());
    await p.poll();
    T.check("the next poll leaves the question where it is", !!p.id("mem-keepmine") && p.after() === row(1) && p.id("mem-banner").textContent === "", [p.said(), p.id("mem-banner").textContent]);
    p.put("USER.md", FOUR.concat(HERS, "and this")); await p.poll();
    T.check("...so does one that finds a still newer file", !!p.id("mem-keepmine") && p.after() === row(1), p.said());
    p.d.activeElement.blur(); await p.click(p.$('[data-rm="0"]'));
    T.check("another Remove is not sent: the question gets the focus", p.saves().length === 1 && p.say().contains(p.d.activeElement), p.saves().length);
    await p.click(p.$('[data-edit="2"]'));
    T.check("nor does Edit open over it", !p.$(".mem-row input") && p.say().contains(p.d.activeElement));
    await p.click(p.id("mem-loadtheirs"));
    T.check("answered: the newer list, nothing dimmed", p.rows() === FOUR.concat(HERS, "and this").join("|") && !p.$(".mem-row.saving") && !p.say(), p.rows());
    await p.click(p.$('[data-rm="1"]'));
    T.check("...and the next Remove is sent", p.saves().length === 2 && p.st.files["USER.md"].v.join("|") === "likes tea|plays chess|runs on Sundays|" + HERS + "|and this", p.st.files["USER.md"].v);
  });
  await part("a refused save keeps its question: another editor closes", async () => {
    const p = await boot({ "USER.md": FOUR }), add = () => p.id("mem-add");
    await p.click(p.$('[data-edit="0"]')); p.put("USER.md", FOUR.concat(HERS));
    p.type(add(), "bakes bread"); await p.enter(add());
    T.check("(a refused Add asks, an editor is open)", !!p.id("mem-keepmine") && !!p.$('.mem-row[data-i="0"] input'));
    await p.click(p.$("[data-cancel]"));
    T.check("Cancel in that editor: the question is still there, the fact still dimmed", !!p.id("mem-keepmine") && p.after() === add().closest(".mem-composer") &&
      p.$$("#mem-rows .mem-row").every((x) => x.classList.contains("saving")), p.said());
    await p.dbl("#mem-keepmine");
    T.check("...and it still works", p.st.files["USER.md"].v.join("|") === FOUR.concat("bakes bread").join("|") && !p.say() && !p.$(".mem-row.saving"), p.st.files["USER.md"].v);
    p.put("USER.md", FOUR.concat(HERS)); await p.click(p.$('[data-rm="4"]')); p.w.__click(p.id("mem-keepmine"), { detail: 2 }); await p.settle();
    T.check("the second click of a double-click on Remove does not answer it", p.st.files["USER.md"].v.join("|") === FOUR.concat(HERS).join("|") && !!p.id("mem-keepmine"), p.st.files["USER.md"].v);
  });
  await part("a save that ends in another tab blocks nothing there", async () => {
    const p = await boot({ "USER.md": FOUR, "MEMORY.md": ["note one", "note two"] });
    let go; p.st.slow = { "MEMORY.md": new Promise((r) => { go = r; }) };
    await p.open("MEMORY.md"); const done = p.hold(); await p.click(p.$('[data-rm="1"]')); p.st.slow = null; go(); await p.settle(); await done();
    T.check("(the fact is gone, the other file is open)", p.st.files["USER.md"].v.length === 3 && p.rows() === "note one|note two", p.rows());
    await p.click(p.$('[data-rm="0"]')); p.type(p.id("mem-add"), "note three"); await p.enter(p.id("mem-add"));
    T.check("Remove and Add work there", p.st.files["MEMORY.md"].v.join("|") === "note two|note three", p.st.files["MEMORY.md"].v);
  });
  await part("a file gone on disk: the offer survives a refusal", async () => {
    const p = await boot({ "USER.md": FOUR });
    delete p.st.files["USER.md"]; p.st.say.create = fail(500, "disk full");
    p.type(p.id("mem-add"), "bakes bread"); await p.enter(p.id("mem-add")); await p.click(p.id("mem-recreate"));
    T.check("a refused Re-create says why and can be pressed again", /^Not re-created: disk full\./.test(p.said()) && !!p.id("mem-recreate"), p.said());
    p.st.say.create = null; p.put("USER.md", [HERS]); await p.click(p.id("mem-recreate"));
    T.check("made by Hermes meanwhile: theirs or mine", !!p.id("mem-loadtheirs") && !!p.id("mem-keepmine"), p.said());
    await p.click(p.id("mem-loadtheirs"));
    T.check("...theirs, with the fact in the field", p.rows() === HERS && p.id("mem-add").value === "bakes bread", [p.rows(), p.id("mem-add").value]);
  });
  await part("the poll and a half-typed fact", async () => {
    const p = await boot({ "USER.md": FOUR, "notes.md": "hello" }), add = () => p.id("mem-add");
    p.type(add(), "half typed"); p.put("USER.md", FOUR.concat(HERS)); await p.poll();
    T.check("no conflict: the newer list, the draft in its field, the focus on it", !p.say() && p.rows() === FOUR.concat(HERS).join("|") && add().value === "half typed" && p.d.activeElement === add(), [p.said(), p.rows(), add().value]);
    T.check("...and it is said", p.id("mem-banner").textContent === "Hermes just updated this.", p.id("mem-banner").textContent);
    await p.enter(add());
    T.check("...Enter adds to the newer list", p.st.files["USER.md"].v.join("|") === FOUR.concat(HERS, "half typed").join("|"), p.st.files["USER.md"].v);
    await p.click(p.$('[data-edit="1"]')); p.type(p.$(".mem-row input"), ""); p.put("USER.md", FOUR.concat(HERS, "newer")); await p.poll();
    T.check("an open editor still asks", !!p.id("mem-keepmine"));
    await p.click(p.id("mem-keepmine"));
    T.check("...Keep mine with nothing in it never stores the older list", p.st.files["USER.md"].v.join("|") === FOUR.concat(HERS, "newer").join("|") && !p.say(), p.st.files["USER.md"].v);
    p.w.__key(p.$(".mem-row input"), "Escape"); await p.settle();
    await p.open("notes.md"); p.type(p.id("mem-ta"), "hello, mine"); p.put("notes.md", "theirs"); await p.click(p.id("mem-save"));
    T.check("(free-form: a conflict)", !!p.id("mem-keepmine"));
    await p.click(p.id("mem-revert")); await p.poll();
    T.check("...Revert ends it, and the poll shows theirs", p.id("mem-ta").value === "theirs" && !p.say(), [p.id("mem-ta").value, p.said()]);
  });
  await part("a create, delete or restore waits for the one before it", async () => {
    const t = (n) => ({ trash_name: n + ".1700000000.md", orig: n, deleted_at: 1, size: 1 });
    const p = await boot({ "USER.md": FOUR, "notes.md": "hello" }, { trash: [t("a.md"), t("b.md")] });
    let done = p.hold(), asks = 0; p.w.prompt = () => { asks++; return "Second"; };
    await p.click(p.$('[data-create="MEMORY.md"]')); await p.click(p.id("mem-new")); await p.click(p.id("mem-new"));
    T.check("(one is out)", p.saves("create").length === 1);
    await done();
    T.check("the file named meanwhile is made too, once", !!p.st.files["MEMORY.md"] && !!p.st.files["Second.md"] && p.saves("create").length === 2 && p.$("#mem-strip .on").title.indexOf("Second.md") === 0, p.saves("create"));
    asks = 0; p.w.__click(p.id("mem-new"), { detail: 2 }); await p.settle();
    T.check("New file, moved under a double-click on Create agent notes, does not ask for a name", asks === 0);
    done = p.hold(); await p.click(p.$$("[data-restore]")[0]); await p.click(p.$$("[data-restore]")[0]); await p.click(p.$$("[data-restore]")[1]); await done();
    T.check("two files restored one after the other", p.saves("restore").length === 2 && !!p.st.files["a.md"] && !!p.st.files["b.md"], p.saves("restore"));
    let sure = 0; p.w.confirm = () => { sure++; return true; };
    await p.open("notes.md"); done = p.hold(); await p.click(p.id("mem-del")); await p.click(p.id("mem-del")); await done();
    T.check("Delete asks and sends once", sure === 1 && p.saves("delete").length === 1 && !p.st.files["notes.md"], [sure, p.saves("delete").length]);
  });

  await part("your model: one save at a time, Enter, and the words", async () => {
    const p = await boot({ "GOALS.md": "Ship it\n§\nLearn Danish\n§\nRun a marathon" });
    const g = '#mind-extra-youmodel [data-file="GOALS.md"] ';
    let go; p.st.wait = new Promise((r) => { go = r; });
    const b = p.$(g + '[data-i="1"] [data-rm]'); p.w.__click(b); p.w.__click(b); await p.settle(); go(); p.st.wait = null; await p.settle();
    T.check("memory-9: a second press while a save is out is dropped, Hermes is not blamed", p.saves().length === 1 && p.id("ym-err").textContent === "", [p.saves().length, p.id("ym-err").textContent]);
    await p.click(p.$(g + '[data-i="0"] [data-rm]'));
    T.check("...the next one is sent", p.saves().length === 2 && p.st.files["GOALS.md"].v === "Run a marathon", p.st.files["GOALS.md"].v);
    p.st.say.save = fail(500, "disk full"); await p.click(p.$(g + "[data-rm]")); p.st.say.save = null; await p.click(p.$(g + "[data-rm]"));
    T.check("...also after a refused one", p.saves().length === 4, p.saves().length);
    p.type(p.$(".ym-ppl .nm"), "Alex P"); p.type(p.$(".ym-ppl .nt"), "a friend");
    p.w.__key(p.$(".ym-ppl .nt"), "Enter", { repeat: true }); await p.settle();
    T.check("memory-13: a held Enter adds nobody", p.saves("create").length === 0);
    await p.enter(p.$(".ym-ppl .nt"));
    T.check("memory-13: Enter in the note adds the person", !!p.st.files["people/alex-p.md"], p.saves("create"));
    p.type(p.$(".ym-ppl .nm"), "Grace"); await p.dbl("#ym-paddb");
    T.check("memory-13: a double-click adds one person and complains of nothing", p.saves("create").length === 2 && p.id("ym-err").textContent === "", p.id("ym-err").textContent);
    const hints = p.$$("#mind-extra-youmodel [data-file] .ym-hint").map((x) => x.textContent);
    T.check("also-1: the description does not repeat the heading above it", hints[0] === "Explicit objectives with a time horizon" && hints[1] === "What you are working on", hints);
    T.check("also-2: the heading is in sentence case", /^Your model/.test(p.$("#mind-extra-youmodel h2").textContent), p.$("#mind-extra-youmodel h2").textContent);
    await p.click(p.$("[data-pedit]"));
    T.check("memory-20: the person editor is clear of the name", css(p.w, p.$(".ym-prow .ym-pta"), "margin-top") === "8px", css(p.w, p.$(".ym-prow .ym-pta"), "margin-top"));
  });

  await part("your model: typed while an add is out, and a double-click from above", async () => {
    const p = await boot({ "USER.md": FOUR, "GOALS.md": "Ship it" }, { trash: [{ trash_name: "a.md.1700000000.md", orig: "a.md", deleted_at: 1, size: 1 }] });
    const f = () => p.$('[data-file="GOALS.md"] .ym-add input'), nm = () => p.$(".ym-ppl .nm"), nt = () => p.$(".ym-ppl .nt"), sent = () => p.w.__sent.length;
    let done = p.hold(); p.type(f(), "first goal"); await p.enter(f()); p.type(f(), "second goal"); await done();
    T.check("the next goal is still in the field", p.st.files["GOALS.md"].v === "Ship it\n§\nfirst goal" && f().value === "second goal", f().value);
    await p.enter(f());
    T.check("...and gone once it is stored", /second goal$/.test(p.st.files["GOALS.md"].v) && f().value === "", f().value);
    done = p.hold(); p.type(nm(), "Ann"); p.type(nt(), "a friend"); await p.enter(nt()); p.type(nm(), "Bob"); await done();
    T.check("the next person's name too, the sent note is gone", !!p.st.files["people/ann.md"] && nm().value === "Bob" && nt().value === "", [nm().value, nt().value]);
    p.type(nm(), "Cat"); done = p.hold(); await p.enter(nm()); p.type(nt(), "a colleague"); await done();
    T.check("...and the focus stays where the owner types", nt().value === "a colleague" && p.d.activeElement === nt(), nt().value);
    await p.dbl("[data-restore]", "#ym-onboard");
    T.check("the second click of a double-click on Restore does not start the interview", p.saves("restore").length === 1 && sent() === 0, sent());
    await p.click(p.$("#ym-onboard"));
    T.check("...a click does", sent() === 1, sent());
    const q = await boot({}, { empty: true });
    await q.dbl("#ym-seed", "#ym-onboard2");
    T.check("nor does one on Create the empty files", q.saves("seed").length === 1 && q.w.__sent.length === 0, [q.saves("seed").length, q.w.__sent.length]);
    const r = await boot({}, { empty: true }); r.w.__click(r.$("#ym-seed"), { detail: 2 }); await r.settle();
    T.check("...which ignores a second click itself", r.saves("seed").length === 0);
  });

  await part("also-3: the dots", async () => {
    const p = await boot({ "USER.md": FOUR, "notes.md": "hello", "plans.md": "x" }, { by: { "notes.md": "user" } });
    const dots = p.$$("#mem-strip .mem-chip").filter((c) => c.querySelector(".cdot"));
    T.check("only the file the owner edited last has one, and its title says so", dots.length === 1 && dots[0].getAttribute("data-open") === "notes.md" && /you edited it last/.test(dots[0].title), dots.map((x) => x.title));
    T.check("the detail line says who wrote it in words, without one", /Hermes wrote this/.test(p.$(".mem-prov").textContent) && !p.$(".mem-prov .cdot"));
  });

  const F = (i, o) => Object.assign({ id: i, text: "fact " + i, kind: "fact", source: "youmodel" }, o);
  const ml = "#mind-extra-memlayer ";
  await part("What I know about you: a double-click acts once", async () => {
    const p = await boot({ "USER.md": FOUR }, { facts: [F(1), F(6, { review: true }), F(7, { review: true }), F(8, { review: true })] });
    const btn = (i, a) => ml + 'li[data-id="' + i + '"] [data-act="' + a + '"]';
    await p.click(p.$(ml + '[data-act="review"]')); await p.dbl(btn(6, "approve"), btn(7, "approve"));
    T.check("memory-2: a double-click approves one fact", p.saves("update").length === 1 && p.st.facts[2].review === true, p.saves("update"));
    await p.dbl(btn(7, "arch"), btn(8, "arch"));
    T.check("memory-2: ...and archives one", p.saves("update").length === 2 && !p.st.facts[3].archived, p.saves("update"));

  });
  await part("What I know about you", async () => {
    const p = await boot({ "USER.md": FOUR }, { facts: [F(1), F(6, { review: true })] });
    let go; p.st.wait = new Promise((r) => { go = r; });
    await p.click(p.$(ml + '[data-act="approve-all"]'));
    const lab = (a) => p.$(ml + '[data-act="' + a + '"]');
    T.check("memory-16: Approve all is the one that is busy", lab("approve-all").textContent === "Approving…" && lab("import").textContent === "Import" && lab("import").disabled, [lab("approve-all").textContent, lab("import").textContent]);
    go(); p.st.wait = null; await p.settle();

    p.st.wait = new Promise((r) => { go = r; });
    p.type(p.$(ml + "[data-add-text]"), "bakes bread");
    const a = p.$(ml + '[data-act="add-save"]'); p.w.__click(a); p.w.__click(a, { detail: 2 }); await p.settle(); go(); p.st.wait = null; await p.settle();
    T.check("memory-8: a double-click on Add is one fact, slow server or not", p.saves("fact").length === 1, p.saves("fact").length);
    p.st.say.fact = fail(500, "OperationalError: x"); p.type(p.$(ml + "[data-add-text]"), "again"); await p.click(p.$(ml + '[data-act="add-save"]'));
    T.check("memory-10: a refused add says the dashboard hit an error", p.$(ml + ".mladd .mlerr").textContent === "Not added: the dashboard hit an error", p.$(ml + ".mladd .mlerr").textContent);
    p.st.say.fact = null; await p.click(p.$(ml + '[data-act="add-save"]'));
    T.check("memory-8: ...and it can be pressed again after it", p.saves("fact").length === 3, p.saves("fact").length);

    const per = () => p.$$(ml + ".mlstat").filter((x) => /tokens per turn/.test(x.textContent))[0].querySelector("b").textContent;
    const pv = () => p.$(ml + "[data-ml-prevout]").textContent;
    await p.w.hermesMemLayer.runPreview("tea", true); await p.settle();
    T.check("(injection on: a figure and the block alone)", per() === "≤ 167" && /^\[memory\] likes tea/.test(pv()), [per(), pv()]);
    const sw = p.$(ml + '[data-ml="enabled"]'); sw.checked = false; sw.dispatchEvent(new p.w.Event("change", { bubbles: true })); await p.settle();
    T.check("memory-6: injection off costs 0 tokens per turn", per() === "0", per());
    T.check("memory-6: ...and the preview says the block is not added", /^Memory injection is off\. With it on, this would be added:/.test(pv()), pv());
    T.check("memory-22: the figures' columns fit six in 540px", (() => { const m = /minmax\((\d+)px/.exec(css(p.w, p.$(ml + ".mlstats"), "grid-template-columns")), g = /(\d+)px$/.exec(css(p.w, p.$(ml + ".mlstats"), "gap"));
      return !!m && !!g && 6 * m[1] + 5 * g[1] <= 540; })(), css(p.w, p.$(ml + ".mlstats"), "grid-template-columns"));
    p.st.say.facts = fail(500, "OperationalError: x"); await p.w.hermesMemLayer.refresh(); await p.settle();
    T.check("memory-18: a failed read is worded like the cards beside it", p.$(ml + ".mlfail").textContent === "Could not load your factsRetry", p.$(ml + ".mlfail").textContent);
    T.check("no page error", p.w.__errors.length === 0, p.w.__errors.map(String));
  });
  T.done();
})().catch((e) => { console.log("  FAIL harness threw " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
