// Reaudit 2026-12-21, key "l-cards" — the last round on the settings cards.
//
//   Memory      a refused fact stays in its field when the re-read fails too, is
//               given back after a Retry, and Retry never stores it twice
//   You-Model   after a conflict the edit is in that entry's own editor, on the
//               new file; a person card saves on the second try
//   Trust       the redraw after a save never passes through the placeholder
//               (WebKit clamps the scroll to it and does not come back)
//   the rest    dates on one line, no system error text or path, 40px chips,
//               one retention read a minute
//
// The REAL index.html and aux_*.js on the mini DOM.
"use strict";
const fs = require("fs"), path = require("path");
const { bootDashboard, createWindow, computedValue, harness } = require("./_a11y_dom.js");
const T = harness("reaudit l-cards");
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const src = (f) => fs.readFileSync(path.join(REPO, "dashboard", f), "utf8");
const css = (w, el, p, pseudo) => { const r = el && computedValue(w, el, p, pseudo || null, { width: 1440 }); return r ? r.value : "(unset)"; };
const settle = async (w) => { for (let i = 0; i < 6; i++) await w.__tick(); };
const fail = (status, error, extra) => ({ __status: status, body: Object.assign({ ok: false, error: error }, extra || {}) });
const DEAD = { __reject: "network down" };
const copy = (x) => JSON.parse(JSON.stringify(x));
const OLD = Math.floor(new Date(2024, 11, 21, 16, 10).getTime() / 1000);

(async function main() {
  const posts = [], gets = {};
  const now = {
    file: { ok: true, name: "USER.md", kind: "entries", entries: ["likes tea", "lives in Paris"], char_used: 30, char_limit: 2000, etag: "e1", size: 30, last_writer: "user" },
    list: { ok: true, files: [{ name: "USER.md", last_writer: "user" }], trash: [], limits: {} },
    ym: null, perm: null, sc: null, post: { ok: true }
  };
  const YM = (etag, entries, people) => ({ ok: true, filled: 1, total: 1, empty: false,
    files: [{ name: "GOALS.md", label: "Goals", exists: true, etag: etag, entries: entries, char_used: 1, char_budget: 4000 }], people: people || [] });
  const ADA = (etag) => ({ name: "people/ada.md", slug: "ada", content: "Ada v1", preview: "Ada", etag: etag, mtime: OLD });
  now.ym = YM("g1", ["Ship it", "Learn Norwegian\nEvery day"], [ADA("p1")]);
  now.perm = { ok: true, exists: true, trusted: true, sha: "s1", recent: [{ ts: OLD, action: "asked" }],
    classes: [{ id: "delete", label: "Delete files", risk: "high", tier: "ask", patterns: [] }],
    patterns: { "delete in root path": "auto", "kill a process": "never" } };
  now.sc = { ok: true, available: true, pending: [], shortcuts: [{ id: "a", name: "Lights", exposed: false, risk: { level: "low", label: "Lights" } }], recent: [{ ts: OLD, status: "done", name: "Lights" }] };
  const route = (k) => function (u, init) {
    if ((init || {}).method !== "POST") { gets[k] = (gets[k] || 0) + 1; const v = now[k]; return typeof v === "function" ? v() : copy(v); }
    posts.push(JSON.parse(init.body));
    return typeof now.post === "function" ? now.post() : now.post;
  };
  const w = await bootDashboard({
    aux: ["aux_settings_shell.js", "aux_watchtower.js", "aux_memory.js", "aux_youmodel.js", "aux_trust.js", "aux_shortcuts.js"],
    routes: { "/api/memory/list": route("list"), "/api/memory/file": route("file"), "/api/memory/save": route("file"),
      "/api/youmodel": route("ym"), "/api/permissions": route("perm"), "/api/shortcuts": route("sc"), "/api/shortcuts/config": route("sc") }
  });
  const d = w.document, id = (x) => d.getElementById(x);
  w.confirm = () => true;
  const fire = (el, t) => el.dispatchEvent(new w.Event(t, { bubbles: true }));
  const key = (el, k) => el.dispatchEvent(new w.KeyboardEvent("keydown", { key: k, bubbles: true }));
  const show = async (el) => { const p = el.closest(".set-sec,[id^=sec-]"); if (p) { w.settingsShow(p.id); await settle(w); } };
  const press = async (el) => { await show(el); el.focus(); el.click(); await settle(w); };
  const type = async (el, v) => { await show(el); el.value = v; fire(el, "input"); el.focus(); key(el, "Enter"); await settle(w); };
  w.__run("setView('mind')"); await settle(w); await w.mindExtras(); await settle(w);

  // ---- Memory: the dashboard is down -----------------------------------------
  w.renderMemoryPanel({}); await settle(w);
  const ml = id("mem-list"), rows = () => Array.prototype.map.call(ml.querySelectorAll("#mem-rows .t"), (t) => t.textContent).join("|");
  const F0 = now.file, L0 = now.list;
  now.post = now.file = now.list = DEAD;
  await type(id("mem-add"), "a long fact I typed");
  T.check("memory down: the refused fact is still in the add field, over the stored list, and focused",
    !!id("mem-add") && id("mem-add").value === "a long fact I typed" && rows() === "likes tea|lives in Paris" && d.activeElement === id("mem-add"), [rows(), ml.textContent.slice(0, 160)]);
  T.check("memory down: ...with the reason", !!id("mem-say") && id("mem-say").textContent === "Not saved: the dashboard did not answer." &&
    id("mem-say").previousElementSibling === id("mem-add").closest(".mem-composer"), id("mem-list").textContent.slice(0, 200));
  w.renderMemoryPanel({}); await settle(w);
  T.check("(the panel drawn again while it is down has only Retry)", !id("mem-add") && !!id("mem-retry"));
  now.file = F0; now.list = L0; await press(id("mem-retry"));
  T.check("memory down: the fact is there again after Retry", id("mem-add").value === "a long fact I typed" && rows() === "likes tea|lives in Paris", id("mem-add").value);
  now.file = DEAD; await press(ml.querySelector('[data-open="USER.md"]'));
  T.check("(a file that cannot be read has its own Retry)", !id("mem-add") && !!id("mem-retry-file"));
  now.file = F0; await press(id("mem-retry-file"));
  T.check("memory down: ...and gives the fact back too", id("mem-add").value === "a long fact I typed", id("mem-add").value);
  id("mem-add").value = ""; fire(id("mem-add"), "input");
  now.file = DEAD; await press(ml.querySelector('[data-edit="1"]'));
  const inp = () => ml.querySelector('.mem-row[data-i="1"] input');
  await type(inp(), "lives in Oslo");
  T.check("memory down: a refused edit is still open with its text", !!inp() && inp().value === "lives in Oslo" && d.activeElement === inp(), rows());
  now.file = F0; key(inp(), "Escape"); await settle(w);
  T.check("(Escape: the stored fact)", rows() === "likes tea|lives in Paris", rows());

  // ---- Memory: Hermes is still writing, then Retry ----------------------------
  const timers = []; const st = w.setTimeout;
  w.setTimeout = function (fn, ms) { if (ms === 1500) { timers.push(fn); return 0; } return st.apply(w, arguments); };
  w.__run("setTimeout = window.setTimeout");
  posts.length = 0; now.post = fail(423, "locked");
  await type(id("mem-add"), "plays chess");
  if (timers.length) { timers.shift()(); await settle(w); } else await w.__tick(1700);
  await settle(w);
  T.check("memory locked: the fact is back in the field, with Retry", id("mem-add").value === "plays chess" && !!id("mem-retry2") && posts.length === 2, [id("mem-add").value, posts.length]);
  now.post = { ok: true, etag: "e2", char_used: 40 };
  await press(id("mem-retry2"));
  T.check("memory locked: a Retry that works stores it once and empties the field",
    id("mem-add").value === "" && rows() === "likes tea|lives in Paris|plays chess" && posts.length === 3 && posts[2].entries.join("|") === "likes tea|lives in Paris|plays chess", [id("mem-add").value, rows()]);
  key(id("mem-add"), "Enter"); await settle(w);
  T.check("memory locked: ...so the next Enter saves nothing", posts.length === 3, posts.length);

  // ---- You-Model: conflict -----------------------------------------------------
  const ym = () => id("mind-extra-youmodel"), G = (s) => ym().querySelector('[data-file="GOALS.md"] ' + s), said = () => id("ym-err").textContent;
  const two = "Learn Finnish\nEvery morning";
  G(".ym-add input").value = "Buy a boat";
  await press(G('[data-i="1"] [data-edit]'));
  G("textarea").value = two; fire(G("textarea"), "input"); posts.length = 0;
  now.post = fail(409, "conflict", { current: { etag: "g2" } });
  now.ym = YM("g2", ["New from Hermes", "Ship it", "Learn Norwegian\nEvery day"], [ADA("p1")]);
  await press(G("[data-sv]"));
  T.check("you-model conflict: the edit is in that entry's editor, line for line, and focused",
    !!G('[data-i="2"] textarea') && G('[data-i="2"] textarea').value === two && d.activeElement === G("textarea"), G(".ym-rows").textContent);
  T.check("you-model conflict: ...the add field keeps its own draft", G(".ym-add input").value === "Buy a boat", G(".ym-add input").value);
  T.check("you-model conflict: ...and the sentence is true", said() === "Hermes updated GOALS.md meanwhile — reloaded. Your text is still in its editor, not saved yet.", said());
  // the entry itself was changed: never written over it
  now.ym = YM("g3", ["New from Hermes", "Ship it", "Learn Danish"], [ADA("p1")]);
  await press(G("[data-sv]"));
  T.check("you-model conflict: with the entry gone, the text is a new entry", G("textarea").value === two && /changed or removed, so your text is in a new entry, not saved yet\.$/.test(said()) &&
    /Learn Danish/.test(G(".ym-rows").textContent), said());
  now.post = DEAD; now.ym = DEAD;                 // even a reload that fails keeps it
  await w.youModelPanel(); await settle(w);
  now.ym = YM("g3", ["New from Hermes", "Ship it", "Learn Danish"], [ADA("p1")]);
  await press(id("ym-retry"));
  T.check("you-model: ...also over a failed read and its Retry", !!G("textarea") && G("textarea").value === two);
  now.post = { ok: true }; await press(G("[data-sv]"));
  const p = posts[posts.length - 1];
  T.check("you-model: the next save has the new etag and every entry", posts[1].base_etag === "g2" && p.base_etag === "g3" && p.content === ["New from Hermes", "Ship it", "Learn Danish", two].join("\n§\n"), p);
  T.check("you-model: ...and the stored editor closes", !G("textarea") && said() === "" && G(".ym-add input").value === "Buy a boat", said());

  for (const withCurrent of [true, false]) {      // the refusal carries the etag; without it, the card is read
    now.ym = YM("g3", ["Ship it"], [ADA("p1")]); await w.youModelPanel(); await settle(w);
    await press(ym().querySelector("[data-pedit]"));
    const ta = () => ym().querySelector("#ym-people textarea"); ta().value = "Ada\nmine"; posts.length = 0;
    now.post = fail(409, "conflict", withCurrent ? { current: { etag: "p2" } } : {}); now.ym = YM("g3", ["Ship it"], [ADA("p2")]);
    await press(ym().querySelector("#ym-people [data-sv]"));
    T.check("you-model person: the text stays, and the sentence says what a second save does", ta().value === "Ada\nmine" &&
      said() === "Hermes updated the card for “ada” meanwhile. Your text is not saved yet; saving again replaces Hermes’ version.", said());
    now.post = { ok: true }; const asked = [], yes = w.confirm;
    w.confirm = (m) => { asked.push(m); return false; };          // the second click of a double-click
    await press(ym().querySelector("#ym-people [data-sv]"));
    T.check("you-model person: replacing Hermes' card is asked for, and No sends nothing", posts.length === 1 && ta().value === "Ada\nmine" &&
      asked.join() === "Replace Hermes’ version of the card for “ada” with your text?", [asked, posts.length]);
    w.confirm = yes; await press(ym().querySelector("#ym-people [data-sv]"));
    T.check("you-model person: the second save sends the new etag, and lands", posts.length === 2 && posts[0].base_etag === "p1" && posts[1].base_etag === "p2" && posts[1].content === "Ada\nmine" && !ta(), posts);
  }

  // the sentence speaks of an open editor, so it goes when the editor does
  now.ym = YM("g3", ["Ship it"], [ADA("p1")]); await w.youModelPanel(); await settle(w);
  await press(ym().querySelector("[data-pedit]")); ym().querySelector("#ym-people textarea").value = "x";
  now.post = fail(409, "conflict", { current: { etag: "p2" } }); await press(ym().querySelector("#ym-people [data-sv]"));
  const before = said(); await press(ym().querySelector("#ym-people [data-cx]"));
  T.check("you-model person: Cancel after a conflict takes the sentence away", before !== "" && said() === "" && !ym().querySelector("#ym-people textarea"), [before, said()]);
  let late; now.post = () => new Promise((r) => { late = r; });      // Cancel while the save is on its way
  await press(ym().querySelector("[data-pedit]")); ym().querySelector("#ym-people textarea").value = "x"; posts.length = 0;
  const sv = ym().querySelector("#ym-people [data-sv]"); await press(sv); await press(sv);
  T.check("you-model person: a double-click is one save", posts.length === 1, posts);
  await press(ym().querySelector("#ym-people [data-cx]")); late(fail(409, "conflict", { current: { etag: "p2" } })); await settle(w);
  T.check("you-model person: ...cancelled meanwhile, its refusal says nothing of text that is gone", said() === "" && !ym().querySelector("#ym-people textarea"), said());
  await press(G('[data-i="0"] [data-edit]')); G("[data-ed]").value = "Ship it now";
  now.post = fail(409, "conflict", { current: { etag: "g4" } }); now.ym = YM("g4", ["Ship it"], [ADA("p1")]); await press(G("[data-sv]"));
  const b2 = said(); await press(G("[data-cx]"));
  T.check("you-model entry: ...and so does Cancel there", b2 !== "" && said() === "" && !G('[data-i="0"] [data-ed]'), [b2, said()]);

  // ---- Trust: no placeholder between a save and its redraw ----------------------
  const tp = () => id("mind-extra-trust");
  // the track is as wide as the longest date in the list, in characters of the mono face
  const oneLine = (el) => css(w, el, "white-space") === "nowrap" && css(w, el, "width") === "calc(var(--tw)*1ch)" && css(w, el, "font-family") === "var(--mono)" &&
    new RegExp("--tw:\\s*" + el.textContent.length + "\\b").test(el.parentNode.parentNode.getAttribute("style"));
  T.check("trust: a year date stays on one line", /, \d{4}, /.test(tp().querySelector(".tp-dtime").textContent) && oneLine(tp().querySelector(".tp-dtime")), [tp().querySelector(".tp-dtime").textContent, css(w, tp().querySelector(".tp-dtime"), "width")]);
  const seen = () => ({ skel: !!tp().querySelector(".tp-skel"), rows: tp().querySelectorAll(".tp-row").length });
  let during = null; const P0 = now.perm;
  const watch = (v) => { during = null; now.perm = () => { during = seen(); return typeof v === "function" ? v() : copy(v); }; };
  const whole = () => !!during && !during.skel && during.rows === 1;
  now.post = fail(500, "The policy file is read only.");
  watch(P0); await press(tp().querySelectorAll("[data-pclear]")[1]);
  T.check("trust: a refused Clear reads again with the card still whole", whole(), during);
  T.check("trust: ...and says so at that pattern", tp().querySelector(".tp-prow .tp-note").textContent === "Not cleared: The policy file is read only.");
  watch(() => DEAD); now.post = DEAD; await press(tp().querySelectorAll("[data-pclear]")[1]);
  T.check("trust: ...also when the read fails: the policy as it was, and the reason", whole() && tp().querySelectorAll("[data-pclear]").length === 2 &&
    /^Not cleared: the dashboard did not answer$/.test(tp().querySelector(".tp-prow .tp-note").textContent), tp().textContent.slice(-200));
  now.post = { ok: true }; await press(tp().querySelectorAll("[data-pclear]")[1]);
  T.check("trust: a Clear that worked never shows the old policy as the current one", whole() && !tp().querySelector("[data-pclear]") && !!id("tp-retry"), tp().textContent.slice(0, 120));
  now.perm = Object.assign({}, P0, { trusted: false }); await w.trustPanel(); await settle(w);
  now.post = fail(409, "The policy file changed.", { stale: true }); w.alert = () => {};
  watch(Object.assign({}, P0, { trusted: false })); posts.length = 0; await press(id("tp-retrust"));
  T.check("trust: re-trust does the same", whole() && JSON.stringify(posts[0]) === '{"op":"retrust","sha":"s1"}', [during, posts]);
  during = null; await press(tp().querySelector('.tp-row [data-tier="never"]'));
  T.check("trust: ...and a stale save", whole() && tp().querySelector(".tp-eb").textContent === "The policy file changed.", [during, tp().querySelector(".tp-eb").textContent]);

  // ---- Shortcuts -----------------------------------------------------------------
  const sb = () => id("mind-extra-shortcuts");
  T.check("shortcuts: a year date stays on one line", /, \d{4}, /.test(sb().querySelector(".sb-dtime").textContent) && oneLine(sb().querySelector(".sb-dtime")), [sb().querySelector(".sb-dtime").textContent, css(w, sb().querySelector(".sb-dtime"), "width")]);
  for (const [raw, want] of [["could not save config: [Errno 13] Permission denied: '/Users/me/.hermes/shortcuts.json'", "could not save config"],
    ["PermissionError: [Errno 13] Permission denied: '/Users/me/x'", "Not changed: the dashboard hit an error"], ["Could not open /Users/me/My/x.json", "Could not open a file"],
    ["unknown shortcut id (refresh the list)", "unknown shortcut id (refresh the list)"]]) {
    now.post = fail(500, raw); await press(sb().querySelector(".sb-tog"));
    T.check("shortcuts: " + raw.slice(0, 34) + "… reads: " + want, sb().querySelector(".sb-status").textContent === want, sb().querySelector(".sb-status").textContent);
  }
  T.check("no page error", w.__errors.filter((e) => !/network down/.test(String(e))).length === 0, w.__errors.map(String));

  // ---- the clipboard sheet, the recorder, evals and the drill ----------------------
  const c = createWindow({ html: "<!doctype html><html><head></head><body></body></html>", width: 900, height: 600 });
  c.__routes = { "/api/clip/actions": { ok: true, actions: { rewrite: { label: "Rewrite", opts: [] }, explain: { label: "Explain", opts: [] } } } };
  c.__run(src("aux_clip.js"), "aux_clip.js"); await settle(c); c.hermesClip.open(); await settle(c);
  const chip = c.document.querySelector("#clip-sheet .chip");
  T.check("clipboard: an action chip has a 40px target", !!chip && css(c, chip, "position") === "relative" && css(c, chip, "inset", "::after") === "-5px 0", css(c, chip, "inset", "::after"));

  const r = await bootDashboard({ aux: ["aux_recorder.js", "aux_evals.js"], routes: {} });
  let reads = 0, answer = { ok: true, retain_days: 90, min_days: 14, rows: 5 };
  r.__routes["/api/recorder/retention"] = () => { reads++; return answer; };
  await r.__run("recLoadRetention(true)"); await settle(r);
  answer = fail(500, "internal: x"); r.__run("recRetain.at = 0"); reads = 0;
  for (let i = 0; i < 10; i++) { await r.__run("recLoadRetention()"); await settle(r); }
  T.check("recorder: a refused retention read waits its minute like any other", reads === 1 && r.__run("recRetain.data.retain_days") === 90, reads);
  T.check("recorder: an unreadable diff is said once", !/Not available: /.test(src("aux_recorder.js")) && /"Could not load the diff: " \+ recE\(recReason\(d\.diff_error\)\)/.test(src("aux_recorder.js")));

  const cases = (x) => r.hermesEvals.casesHTML([Object.assign({ case: "a", label: "A", passed: false, latency_ms: 1 }, x)]);
  for (const n of ["RemoteDisconnected: Remote end closed connection without response", "IncompleteRead: IncompleteRead(12 bytes read)", "BadStatusLine: x"])
    T.check("evals: " + n.split(":")[0] + " is no connection", /<span class="evdetail">no connection<\/span>/.test(cases({ error: true, detail: "infrastructure error: " + n })), cases({ error: true, detail: "infrastructure error: " + n }));
  T.check("evals: a case that raised shows no exception name", /<span class="evdetail">not available<\/span>/.test(cases({ error: false, detail: "case error: KeyError: 'x'" })));
  T.check("evals: a wrong answer keeps its own words", /called no tool/.test(cases({ error: false, detail: "called no tool" })));
  const pro = src("aux_promotion.js"), a = pro.indexOf("  function plain(x)"), plain = new Function(pro.slice(a, pro.indexOf("  function nameOf(")) + "; return plain;")();
  T.check("drill: the same three are no connection", ["RemoteDisconnected: x", "case error: IncompleteRead: y", "BadStatusLine: z"].every((t) => plain(t) === "no connection"));
  T.done();
})().catch(function (e) { console.log("  FAIL crashed: " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
