// What the Settings round of 2026-12-21 left open on System & Data and on the
// Vitals card. One check per behaviour:
//   * Vitals: RAM is judged against the limit the dashboard acts on; an empty
//     range is not "nothing recorded yet"; every approval is accounted for
//   * Config as code: Export hands over the path, not a git command; the typed
//     note survives a redraw
//   * Traces: a date being typed is never redrawn; zeros are all quiet
//   * Health: what needs the owner comes first; a failed run is said at the top
//   * Code graph: only the newest question answers, and the question is kept
//   * Software update: a Mac ahead of the newest release, a refused update beside
//     its button, bold lines in the notes as headings
//
// The REAL aux files run on the mini DOM (_a11y_dom.js) against fake /api
// answers. No dashboard, no model, no network.
"use strict";
const fs = require("fs");
const path = require("path");
const { createWindow, harness } = require("./_a11y_dom.js");
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const T = harness("settings: system & data, vitals");
const FAIL = { __status: 500, body: { ok: false, error: "ValueError: boom" } };

const HTML = "<!doctype html><html><head></head><body>" +
  '<button id="tab-mind" role="tab" title="Settings"><span class="lbl">Settings</span></button>' +
  '<div id="view-mind"><section class="set-panel" id="sec-insights"><div class="set-body"></div></section>' +
  '<section class="set-panel" id="sec-system"><div class="set-body"></div></section></div></body></html>';

function page(files, routes) {
  const w = createWindow({ html: HTML });
  w.__routes = Object.assign({}, routes);
  w.__defaultRoute = FAIL;
  w.confirm = function () { return false; };
  w.toast = function () {};
  for (const f of files) w.__run(fs.readFileSync(path.join(REPO, "dashboard", f), "utf8"), f);
  return w;
}
const card = (w, id) => w.document.getElementById("mind-extra-" + id);
const txt = (n) => (n ? String(n.textContent || "").replace(/\s+/g, " ").trim() : "");
const all = (n, sel) => Array.from(n.querySelectorAll(sel));
const active = (w) => w.document.activeElement;
// a comes before b on the page
const before = (a, b) => {
  if (!a || !b) return false;
  const order = Array.from(a.ownerDocument.querySelectorAll("*"));
  return order.indexOf(a) >= 0 && order.indexOf(a) < order.indexOf(b);
};
async function open(w) { await w.mindExtras(); await w.__tick(14); }
async function press(w, el) { w.__click(el); await w.__tick(14); }
async function scenario(name, fn) {
  try { await fn(); } catch (e) {
    T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | "));
  }
}

(async function main() {
  // ---- Vitals --------------------------------------------------------------------
  const MET = (o) => Object.assign({ ok: true, window_days: 1, turns: { n: 0 }, hub_api: { p50: 4, p95: 20 },
    ram: { last: null, idle_gb_p95: null, limit_gb: 50, restart_gb: 56 }, model: { loads: 0, last_load: null },
    approvals: { requested: 0, approved: 0, denied: 0 }, undo: { count: 0 }, targets: {}, counters: { turns: 0 } }, o);
  async function vitals(o) {
    const w = page(["aux_metrics.js"], { "/api/metrics": MET(o) });
    await open(w);
    const c = w.document.getElementById("vitals-card"), tiles = {};
    all(c, ".vt-tile").forEach((t) => {
      const dot = t.querySelector(".vt-dot");
      tiles[txt(t.querySelector(".vt-lbl")).replace(/ (p50|p95|last)$/, "")] = { text: txt(t), cap: txt(t.querySelector(".vt-tsub")),
        dot: dot ? dot.getAttribute("class").replace("vt-dot", "").trim() : "", name: dot ? dot.getAttribute("aria-label") : "" };
    });
    return { w, sub: txt(c.querySelector("#vt-sub")), t: tiles, c };
  }
  const ram = (gb, o) => ({ ram: Object.assign({ last: { gb: gb, state: "idle" }, idle_gb_p95: 23.1, limit_gb: 50, restart_gb: 56 }, o) });

  await scenario("vitals: RAM", async function () {
    let r = (await vitals(ram(26.6))).t.RAM;
    T.check("vitals: a 27B holding its weights is normal: no dot, and the real limit", r.dot === "" && /· limit 50 GB$/.test(r.cap), r);
    r = (await vitals(ram(51))).t.RAM;
    T.check("vitals: over the limit is a warning that names it", r.dot === "warn" && r.name === "Over limit" &&
      /· last sample over the 50 GB limit$/.test(r.cap), r);
    r = (await vitals(ram(58))).t.RAM;
    T.check("vitals: over the restart ceiling is the red one", r.dot === "bad" && r.name === "Well over limit", r);
    r = (await vitals(ram(26.6, { limit_gb: null, restart_gb: null }))).t.RAM;
    T.check("vitals: no limit is invented when the server names none", r.dot === "" && !/target|limit/.test(r.cap), r);
    r = (await vitals(ram(null))).t.RAM;
    T.check("vitals: with no reading there is no limit to compare it with", /^RAM last—/.test(r.text) && r.dot === "" &&
      !/target|limit|0 GB/.test(r.cap), r);
  });

  await scenario("vitals: an empty range", async function () {
    let v = await vitals({ counters: { turns: 44 }, model: { loads: 90, last_load: null } });
    T.check("vitals: no turn in the range is not 'none recorded yet'", v.sub === "No turns in the last 24h", v.sub);
    T.check("vitals: ...and neither is a model load", v.t["Model load"].cap === "none in the last 24h", v.t["Model load"]);
    await press(v.w, v.c.querySelector('#vt-seg b[data-win="7d"]'));
    T.check("vitals: ...in the range that was picked", txt(v.c.querySelector("#vt-sub")) === "No turns in the last 7 days", txt(v.c.querySelector("#vt-sub")));
    v = await vitals({});
    T.check("vitals: a Mac that never ran a turn still says how to log one", /^No turns recorded yet/.test(v.sub) &&
      v.t["Model load"].cap === "no load recorded", v.sub);
  });

  await scenario("vitals: approvals, numbers, words", async function () {
    let v = await vitals({ approvals: { requested: 19, approved: 4, denied: 10, pending: 5 }, undo: { count: 3 } });
    T.check("vitals: every approval asked for is accounted for", v.t.Approvals.cap === "4 approved · 10 denied · 5 unanswered · all time", v.t.Approvals.cap);
    T.check("vitals: one word for the count that never resets", v.t.Undo.cap === "all time", v.t.Undo.cap);
    v = await vitals({ approvals: { requested: 14, approved: 4, denied: 10 } });
    T.check("vitals: nothing unanswered is not mentioned", v.t.Approvals.cap === "4 approved · 10 denied · all time", v.t.Approvals.cap);
    v = await vitals({ turns: { n: 12480, err: 1200 }, approvals: { requested: 3100, approved: 3100, denied: 0 } });
    T.check("vitals: counts carry the thousands separator", v.sub.indexOf("12,480 turns · 1,200 errors") === 0 &&
      v.t.Approvals.text.indexOf("Approvals3,100") === 0 && /^3,100 approved/.test(v.t.Approvals.cap), [v.sub, v.t.Approvals.text]);
    const w = page(["aux_metrics.js"], { "/api/metrics": FAIL });
    await open(w);
    T.check("vitals: the failure reads like every other card's", /Could not load vitals/.test(txt(w.document.getElementById("vitals-card"))),
      txt(w.document.getElementById("vitals-card")).slice(0, 80));
  });

  // ---- Config as code --------------------------------------------------------------
  await scenario("config card", async function () {
    const SNAP = { ok: true, preview: {}, drift: {}, file: { exists: true, valid: true, path: "docs/state-snapshot.json",
      bytes: 2102, exported_at: "2026-07-05T02:10:04-04:00", legacy: true } };
    const w = page(["aux_config.js"], { "/api/config/snapshot": SNAP,
      "/api/config/export": { ok: true, path: "~/.hermes/dashboard/state-snapshot.json", bytes: 2154 } });
    const q = (sel) => card(w, "config").querySelector(sel);
    await open(w);
    const old = q(".cf-old"), meta = q(".cf-file .cf-meta");
    T.check("config: the old location is a line of its own under the row", !!old && !!meta && /old location/.test(txt(old)) &&
      !/old location/.test(txt(meta)) && before(meta, old) && all(card(w, "config"), ".cf-file .cf-meta").length === 1, txt(q(".cf-file")));

    q("#cf-note").value = "before the trip"; if (q("#cf-note").oninput) q("#cf-note").oninput();
    await open(w);
    T.check("config: a typed note survives a redraw", (q("#cf-note").value || q("#cf-note").getAttribute("value")) === "before the trip", q("#cf-note").outerHTML);
    w.__routes["/api/config/export"] = FAIL;
    await press(w, q("#cf-export"));
    T.check("config: an exception's name is not the reason", txt(q("#cf-exmsg")) === "Not exported: the dashboard hit an error", txt(q("#cf-exmsg")));

    w.__routes["/api/config/export"] = { ok: true, path: "~/.hermes/dashboard/state-snapshot.json", bytes: 2154 };
    let clip = [], refuse = false;
    w.webkit = { messageHandlers: { hermesClipWrite: { postMessage: function (m) { if (refuse) throw new Error("no"); clip.push(m.text); } } } };
    await press(w, q("#cf-export"));
    const said = q("#cf-exmsg");
    T.check("config: an Export says where it wrote, and no git command for a file outside any checkout",
      /^Wrote ~\/\.hermes\/dashboard\/state-snapshot\.json \(2\.1 KB\)/.test(txt(said)) && !/git|[Cc]ommit/.test(txt(said)), txt(said));
    T.check("config: the note went with that Export", !(q("#cf-note").value || q("#cf-note").getAttribute("value")), q("#cf-note").outerHTML);
    const copy = said.querySelector("button");
    T.check("config: a real button copies the path", !!copy && txt(copy) === "Copy path");
    if (copy) await press(w, copy);
    T.check("config: ...the path itself, and says so on the button", clip.join() === "~/.hermes/dashboard/state-snapshot.json" && txt(copy) === "Copied", clip);

    const w2 = page(["aux_config.js"], { "/api/config/snapshot": { ok: true, preview: {}, drift: {}, file: { exists: false } } });
    await open(w2);
    const none = card(w2, "config").querySelector(".cf-file");
    T.check("config: 'No snapshot yet' has no icon alone on a line above it", /No snapshot yet/.test(txt(none)) && !none.querySelector("svg"), none && none.innerHTML);
  });
  const CFG = fs.readFileSync(path.join(REPO, "dashboard", "aux_config.js"), "utf8") +
    fs.readFileSync(path.join(REPO, "dashboard", "aux_config.py"), "utf8");
  T.check("config: the Trust panel goes by its name", CFG.indexOf("Settings › Trust") < 0 &&
    CFG.split("Review & re-trust in Permissions & Trust").length === 3);
  T.check("config: 'untrusted until re-trusted' is said once, by the warning", CFG.indexOf("untrusted until re-trusted") < 0);

  // ---- Traces ----------------------------------------------------------------------
  await scenario("traces card", async function () {
    const SUM = (o) => Object.assign({ ok: true, traces: 0, turns: 0, turns_synthetic: 0, tool_spans: 0, truncations: 0, undone: 0 }, o);
    const w = page(["aux_trace.js"], { "/api/trace/summary": SUM({}) });
    await open(w);
    const figs = () => all(card(w, "trace"), ".trstat");
    T.check("traces: every zero is quiet, whichever figure it is", figs().length === 6 && figs().every((f) => f.classList.contains("is-quiet")),
      figs().map((f) => txt(f) + (f.classList.contains("is-quiet") ? " quiet" : "")));
    w.__routes["/api/trace/summary"] = SUM({ traces: 3, turns: 2, tool_spans: 5 });
    await press(w, card(w, "trace").querySelector('button[data-range="custom"]'));
    T.check("traces: ...and a counted one is not", figs().filter((f) => !f.classList.contains("is-quiet")).map(txt).join() === "3traces,2turns,5tool calls",
      figs().filter((f) => !f.classList.contains("is-quiet")).map(txt).join());

    const from = card(w, "trace").querySelector("input[data-from]"), to = card(w, "trace").querySelector("input[data-to]");
    from.focus(); from.value = "2020-01-01"; from.onchange(); await w.__tick(14);
    T.check("traces: a date being typed keeps its field, its value and the keyboard", card(w, "trace").querySelector("input[data-from]") === from &&
      from.value === "2020-01-01" && active(w) === from, active(w).tagName);
    T.check("traces: ...while its message is said", /At most 31 days/.test(txt(card(w, "trace").querySelector('[role="alert"]'))));
    from.value = to.value || to.getAttribute("value"); w.__routes["/api/trace/summary"] = SUM({ traces: 7 });
    from.onchange(); await w.__tick(14);
    T.check("traces: ...and its figures arrive in place", /^7traces/.test(txt(figs()[0])) && !card(w, "trace").querySelector('[role="alert"]') &&
      card(w, "trace").querySelector("input[data-from]") === from, txt(figs()[0]));
    w.__routes["/api/trace/summary"] = FAIL;
    from.onchange(); await w.__tick(14);
    const rt = card(w, "trace").querySelector("[data-tr-retry]");
    w.__routes["/api/trace/summary"] = SUM({ traces: 8 });
    if (rt) await press(w, rt);
    T.check("traces: a Retry drawn in place works", !!rt && /^8traces/.test(txt(figs()[0])), txt(card(w, "trace").querySelector(".trstats")));
    // Custom pressed, then a date picked before that first summary is back: the
    // older answer must not redraw the field either
    const back = [], real = w.fetch;
    w.fetch = (u, o) => String(u).indexOf("/api/trace/summary") !== 0 ? real.call(w, u, o)
      : new Promise((r) => back.push(() => r({ ok: true, status: 200, json: async () => SUM({ traces: back.length }) })));
    w.__click(card(w, "trace").querySelector('button[data-range="custom"]')); await w.__tick(4);
    const f2 = card(w, "trace").querySelector("input[data-from]");
    f2.focus(); f2.value = from.value; f2.onchange(); await w.__tick(4);
    back[0](); await w.__tick(6);
    T.check("traces: ...not even when an older summary answers late", card(w, "trace").querySelector("input[data-from]") === f2, txt(figs()[0]));
    back[1](); await w.__tick(6);
    w.fetch = real;
    w.__routes["/api/trace/export"] = FAIL;
    await press(w, card(w, "trace").querySelector('button[data-dl="jsonl"]'));
    T.check("traces: an export that failed says so in plain words", txt(card(w, "trace").querySelector('[role="alert"]')) === "Not exported: the dashboard hit an error",
      txt(card(w, "trace").querySelector('[role="alert"]')));
  });

  // ---- Health ----------------------------------------------------------------------
  await scenario("health card", async function () {
    const c = (id, status) => ({ id: id, label: id, status: status, detail: "d" });
    const D = { ok: true, generated: 1797902380, summary: { pass: 3, warn: 2, fail: 1 },
      checks: [c("a", "pass"), c("b", "warn"), c("c", "pass"), c("d", "fail"), c("e", "warn"), c("f", "pass")] };
    const w = page(["aux_doctor.js"], { "/api/doctor": D });
    await open(w);
    T.check("health: failed, then warned, then passed, each in the server's order",
      all(card(w, "doctor"), ".doclab").map(txt).join("") === "dbeacf", all(card(w, "doctor"), ".doclab").map(txt).join(""));
    T.check("health: the server's own list is left as it came", w.hermesDoctor.state.data.checks.map((x) => x.id).join("") === "abcdef");
    w.__routes["/api/doctor"] = { __status: 500, body: { ok: false, error: "doctor could not run" } };
    await press(w, card(w, "doctor").querySelector('button[data-act="run"]'));
    let e = card(w, "doctor").querySelector('.docerr[role="alert"]');
    T.check("health: a run that failed is said under the head, above the results", /^Could not run the checks: doctor could not run/.test(txt(e)) &&
      before(e, card(w, "doctor").querySelector(".docsum")), txt(e));
    w.__routes["/api/doctor"] = FAIL;
    await press(w, card(w, "doctor").querySelector('button[data-act="run"]'));
    T.check("health: ...in plain words", txt(card(w, "doctor").querySelector(".docerr")) === "Could not run the checks: the dashboard hit an error",
      txt(card(w, "doctor").querySelector(".docerr")));
    w.__routes["/api/doctor"] = D;
    await press(w, card(w, "doctor").querySelector('button[data-act="run"]'));
    w.__routes["/api/doctor"] = { __status: 500, body: "doctor could not run" };
    await press(w, card(w, "doctor").querySelector('button[data-act="copy"]'));
    e = card(w, "doctor").querySelector('.docerr[role="alert"]');
    T.check("health: a report that failed is said beside Copy report, below the results", /report/.test(txt(e)) &&
      before(card(w, "doctor").querySelector(".doclist"), e) && all(card(w, "doctor"), ".docerr").length === 1, txt(e));
  });

  // ---- Code graph --------------------------------------------------------------------
  await scenario("code graph card", async function () {
    const w = page(["aux_graphify.js"], { "/api/graph/stats": { ok: true, available: true, nodes: 1, edges: 1, communities: 1, god_nodes: [] } });
    const late = {};
    const real = w.fetch, seen = [];
    w.fetch = function (u, o) {
      if (String(u).indexOf("/api/graph/query") !== 0) return real.call(w, u, o);
      const q = decodeURIComponent(String(u).split("q=")[1]);
      seen.push(q);
      return new Promise((r) => { late[q] = () => r({ ok: true, status: 200, json: async () => ({ ok: true, query: q, matches: [{ id: q, label: "node " + q, file: "x.py" }] }) }); });
    };
    await open(w);
    const g = (sel) => card(w, "graphify").querySelector(sel);
    const ask = (q) => { g(".gfy-q input").value = q; if (g(".gfy-q input").oninput) g(".gfy-q input").oninput(); w.__click(g(".gfy-q button")); };
    ask("slow"); ask("fast");
    late.fast(); await w.__tick(6); late.slow(); await w.__tick(6);
    T.check("graph: a slow answer does not replace the newer question's", /node fast/.test(txt(g(".gfy-res"))) && !/node slow/.test(txt(g(".gfy-res"))), txt(g(".gfy-res")));
    ask("late"); ask(""); late.late(); await w.__tick(6);
    T.check("graph: ...nor fill in under a cleared question", txt(g(".gfy-res")) === "", txt(g(".gfy-res")));
    ask("kept"); late.kept(); await w.__tick(6);
    g(".gfy-q input").focus();
    await open(w);
    T.check("graph: a redraw keeps the question, its answer and the keyboard", (g(".gfy-q input").value || g(".gfy-q input").getAttribute("value")) === "kept" &&
      /node kept/.test(txt(g(".gfy-res"))) && active(w) === g(".gfy-q input"), [g(".gfy-q input").outerHTML, txt(g(".gfy-res"))]);
    // Settings left and opened again while a question is out: expand.js removes
    // the card and a new one is built, and the answer belongs in that one
    ask("away");
    card(w, "graphify").remove(); await open(w);
    T.check("graph: a new card still says a question is out", /Searching/.test(txt(g(".gfy-res"))), txt(g(".gfy-res")));
    late.away(); await w.__tick(6);
    T.check("graph: ...and gets its answer", /node away/.test(txt(g(".gfy-res"))) && !/Searching/.test(txt(g(".gfy-res"))), txt(g(".gfy-res")));
    ask("gone"); card(w, "graphify").remove(); late.gone(); await w.__tick(6); await open(w);
    T.check("graph: ...also when it came before the new card", /node gone/.test(txt(g(".gfy-res"))), txt(g(".gfy-res")));
    seen.length = 0;
    const ev = (repeat) => ({ key: "Enter", repeat: repeat, preventDefault: function () {} });
    [false, true, true].forEach((r) => g(".gfy-q input").onkeydown(ev(r)));
    T.check("graph: a held Enter asks once", seen.length === 1, seen);
    const w2 = page(["aux_graphify.js"], {});
    await open(w2);
    T.check("graph: the failure reads like every other card's", /Could not load the code graph/.test(txt(card(w2, "graphify"))));
  });

  // ---- Software update ---------------------------------------------------------------
  await scenario("update card", async function () {
    const VER = { ok: true, version: "1.4.0", checkout: "git", channel: "stable" };
    const w = page(["aux_update.js"], { "/api/version": VER, "/api/update/status": { running: false } });
    const U = w.hermesUpdate, d = w.document;
    const draw = (st) => { const x = d.createElement("div"); x.innerHTML = U.cardHTML(st); return x; };
    const chk = (o) => Object.assign({ current: "1.4.0", latest: "v1.3.2", update_available: false, checked_at: 1700000000, source: "github" }, o);
    let t = txt(draw({ ver: VER, check: chk() }));
    T.check("update: a Mac ahead of the newest release is told that", /You have v1\.4\.0, newer than the latest release, v1\.3\.2/.test(t) && !/Up to date/.test(t), t.slice(0, 300));
    t = txt(draw({ ver: VER, check: chk({ latest: "v1.4.0" }) }));
    T.check("update: one on it is up to date", /Up to date — v1\.4\.0 is the newest release/.test(t) && !/You have/.test(t));
    t = txt(draw({ ver: VER, check: chk({ latest: "abc1234", source: "main" }) }));
    T.check("update: a commit on main is not compared with a version", /Up to date/.test(t) && !/You have/.test(t));
    t = txt(draw({ ver: VER, check: { error: "no connection", latest: null, update_available: false } }));
    T.check("update: a check that failed is not also 'Not checked yet'", /Could not check for updates/.test(t) && !/Not checked yet/.test(t), t.slice(0, 160));

    // a refused update
    w.__routes["/api/update/check"] = chk({ latest: "v1.5.0", update_available: true });
    w.__routes["/api/update/apply"] = { __status: 409, body: { ok: false, reason: "chat_busy", error: "A chat turn is still running." } };
    await U.check(true); await w.__tick(14);
    const go = () => card(w, "update").querySelector(".upd-go");
    go().focus(); await press(w, go());
    const say = go().closest(".upd-row").nextElementSibling;
    T.check("update: a refused update is announced directly under its button", !!say && say.getAttribute("role") === "alert" &&
      txt(say) === "A chat turn is still running." && all(card(w, "update"), ".upd-err").length === 1, txt(say));
    T.check("update: ...with the keyboard back on it", active(w) === go(), active(w).tagName);
    w.__routes["/api/update/apply"] = FAIL;
    await press(w, go());
    T.check("update: ...in plain words", txt(go().closest(".upd-row").nextElementSibling) === "Not started: the dashboard hit an error",
      txt(go().closest(".upd-row").nextElementSibling));
    w.__routes["/api/update/check"] = { __reject: "offline" };
    await U.check(true); await w.__tick(14);
    T.check("update: a check nobody answered is said near the check, not by the Update button",
      /Could not check for updates: The dashboard did not answer \(showing the last successful check\)/.test(txt(card(w, "update"))) &&
      before(all(card(w, "update"), ".upd-err")[0], card(w, "update").querySelector(".upd-avail")) && all(card(w, "update"), ".upd-err").length === 1,
      all(card(w, "update"), ".upd-err").map(txt));

    // the notes
    const P = U.parseNotes("Intro one\nintro two.\n\n**New in this release**\n- One\n  **a wrapped bold line**\n- Two\n\n**Audit fixes:**\n- Three\n\nEvery fix has a test.\n\n### Security\n- Four\n");
    T.check("update: a line that is only bold heads its own list", P.intro === "Intro one intro two." &&
      P.sections.map((s) => s.label + ":" + s.items.length).join() === "New in this release:2,Audit fixes:2,Security:1", JSON.stringify(P));
    T.check("update: a version that did not arrive is worded like every failed read", /Could not load the version/.test(U.cardHTML({ ver: {}, check: chk() })));
    T.check("update: ...in the words it was written in", !/text-transform/.test(U.cardHTML({ ver: VER, check: chk() })));
    T.check("update: ...and a bold line wrapped inside an item is still that item", P.sections[0].items[0].text === "One **a wrapped bold line**",
      P.sections[0] && P.sections[0].items[0]);
  });

  T.done();
})().catch((e) => { console.log("  FAIL threw " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
