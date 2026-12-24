// Reaudit 2026-12-21, key "c-cards2" — what the last round left open in
// Watchtower, Memory, You-Model, "What I know about you", Tool / Prompt budget,
// Dictation, Quick Ask and first-run setup.
//
//   focus    a save, delete, cancel or Retry redraws the card: the keyboard
//            goes back to the control, or to the card's heading, never to body
//   memory / you-model   a refused save gives the typed text back
//   Quick Ask   a refused Stop gives the approval card its buttons back; a
//            clip action while the model starts offers no second start
//   shared   no exception name, 13px section headings, 72ch notes, 40px
//            targets, line icons, dates with the year when it is not this one
//
// The REAL index.html, aux_*.js and Quick Ask run on the mini DOM.
"use strict";
const fs = require("fs"), path = require("path");
const { bootDashboard, createWindow, computedValue, harness } = require("./_a11y_dom.js");
const T = harness("reaudit c-cards2");
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const src = (f) => fs.readFileSync(path.join(REPO, "dashboard", f), "utf8");
const css = (w, el, p, pseudo) => { const r = el && computedValue(w, el, p, pseudo || null, { width: 1440 }); return r ? r.value : "(unset)"; };
const settle = async (w) => { for (let i = 0; i < 6; i++) await w.__tick(); };
const fail = (status, error, extra) => ({ __status: status, body: Object.assign({ ok: false, error: error }, extra || {}) });
const DEAD = { __reject: "network down" };
const OLD = Math.floor(new Date(2024, 11, 21, 16, 10).getTime() / 1000);

const WT = {
  ok: true, rules: [{ id: "r1", type: "system_metric", label: "RAM high", enabled: true, cooldown_min: 30 },
    { id: "r2", type: "system_metric", label: "Disk low", enabled: true, cooldown_min: 30 }],
  stats: { r1: { last_fired: OLD } }, brief: { enabled: true, hour: 8, minute: 0 }, quiet_hours: { start: "22:00", end: "07:00" },
  daily_cap: 20, midday: { enabled: true, hour: 15, minute: 0 }, evening: { enabled: true, hour: 18, minute: 0 },
  breaking: { enabled: true, override_quiet: true, daily_cap: 5 }, master: { briefings: true, news: true },
  web_research: { enabled: false }, config_error: "",
  recent: [{ ts: OLD, label: "RAM high", text: "RAM high\n92%" }]
};
const F0 = { id: 7, text: "Drinks tea", kind: "fact", source: "user", last_used_ts: 0, uses: 0, pinned: false, archived: false, in_snapshot: false, review: false };
const FACTS = { ok: true, facts: [F0, Object.assign({}, F0, { id: 8, text: "Runs on Sundays" })],
  stats: { live: 2, review: 0, pinned: 0, in_snapshot: 0, archived: 0 },
  settings: { enabled: false, budget_chars: 300, episodic: false }, budget_choices: [0, 300, 600, 1200] };
const TB = { ok: true, installed: true, enabled_in_config: true, restart_required: false,
  settings: { enabled: true, max_chars: 24000, spill: false }, est_tokens: 6667, pct_window: 10.2,
  choices: [{ chars: 12000, est_tokens: 3333, pct_window: 5.1 }, { chars: 24000, est_tokens: 6667, pct_window: 10.2 }], stats: { today: { calls: 0 }, last: null }, observed: true };
const PB = { ok: true, profile: "full", current: { est_tokens: 18000, est_seconds: 22.9 }, prompt_size: {}, toolsets: [], lean_profile: [], focused_profile: [] };
const DC = { ok: true, running: true, install: { built: true }, status: {}, today: { mean_ms: 1200 }, recent: [],
  settings: { cleanup: "rules", keep_history: false, dictionary: { teh: "the", hermez: "Hermes" }, app_styles: {} } };
const YM = () => ({ ok: true, filled: 1, total: 1, empty: false,
  files: [{ name: "GOALS.md", label: "Goals", exists: true, etag: "g1", entries: ["Ship it", "Learn Norwegian"], char_used: 1200, char_budget: 4000 }],
  people: [{ name: "people/ada.md", slug: "ada", content: "# Ada\nA friend", preview: "A friend", etag: "p1", mtime: OLD }] });

(async function main() {
  const now = { wt: WT, facts: FACTS, tool: TB, prompt: PB, dict: DC, ym: YM(), post: { ok: true } };
  const posts = [];
  const mem = { "USER.md": { ok: true, name: "USER.md", kind: "entries", entries: ["likes tea", "lives in Paris"], char_used: 1420, char_limit: 2000, etag: "e1", size: 1420, last_writer: "user", last_writer_at: OLD },
    "notes.md": { ok: true, name: "notes.md", kind: "freeform", content: "hello", etag: "f1", size: 5, last_writer: "agent" } };
  const route = (k) => function (u, init) {
    if (init.method !== "POST") return typeof now[k] === "function" ? now[k](u) : now[k];
    posts.push([u, JSON.parse(init.body)]);
    return typeof now.post === "function" ? now.post(u, posts[posts.length - 1][1]) : now.post;
  };
  now.list = { ok: true, files: [{ name: "USER.md", last_writer: "user" }, { name: "notes.md", last_writer: "agent" }], trash: [], limits: {} };
  now.file = (u) => JSON.parse(JSON.stringify(mem[decodeURIComponent(/name=([^&]+)/.exec(u)[1])]));
  const w = await bootDashboard({
    aux: ["aux_settings_shell.js", "aux_watchtower.js", "aux_memory.js", "aux_youmodel.js", "aux_memlayer.js", "aux_toolbudget.js", "aux_promptbudget.js", "aux_dictation.js"],
    routes: {
      "/api/watchtower": route("wt"), "/api/memory/facts": route("facts"), "/api/memory/facts/update": route("facts"),
      "/api/memory/layer": route("facts"), "/api/memory/preview": { ok: true, block: "" }, "/api/tool/budget": route("tool"),
      "/api/prompt/budget": route("prompt"), "/api/dictation": route("dict"), "/api/dictation/settings": route("dict"),
      "/api/youmodel": route("ym"), "/api/youmodel/add": route("ym"), "/api/youmodel/seed": route("ym"),
      "/api/memory/list": route("list"), "/api/memory/file": route("file"), "/api/memory/save": route("file"),
      "/api/memory/create": route("file"), "/api/memory/delete": route("file"), "/api/memory/restore": route("file")
    }
  });
  const d = w.document, id = (x) => d.getElementById(x);
  w.confirm = () => true;
  const fire = (el, type) => el.dispatchEvent(new w.Event(type, { bubbles: true }));
  const key = (el, k) => el.dispatchEvent(new w.KeyboardEvent("keydown", { key: k, bubbles: true }));
  const at = () => { const a = d.activeElement; return a ? a.tagName + (a.id ? "#" + a.id : "") + (a.className ? "." + a.className : "") + " " + (a.textContent || "").slice(0, 30) : "none"; };
  const on = (el) => !!el && d.activeElement === el;
  // the Settings panel the control is in (the DOM focuses nothing hidden)
  const show = async (el) => { const p = el.closest(".set-sec,[id^=sec-]"); if (p) { w.settingsShow(p.id); await settle(w); } };
  const press = async (el) => { await show(el); el.focus(); el.click(); await settle(w); };
  // ---- raw exceptions, the way the servers really write them ----------------
  const CARDS = [["mind-extra-toolbudget", "tool", "Long tool resultsCould not load this setting", "tool budget could not be read — PermissionError: [Errno 13] Permission denied"],
    ["mind-extra-promptbudget", "prompt", "Tools it can useCould not load this setting", "prompt budget could not be read — YAMLError: line 3"],
    ["mind-extra-memlayer", "facts", "Could not load your facts", "OperationalError: database is locked"],
    ["mind-extra-dictation", "dict", "DictationCould not load the dictation settings", "internal: OSError: [Errno 5]"]];
  const GOOD = Object.assign({}, now);
  for (const [, k, , raw] of CARDS) now[k] = fail(500, raw);
  w.__run("setView('mind')"); await settle(w); await w.mindExtras(); await settle(w);
  for (const [cid, k, noun] of CARDS) {
    const good = GOOD[k], c = id(cid);
    // a card that is a row has no wrapper beside its <style>
    const said = () => Array.from((c.querySelector(".body") || c).children).filter((x) => x.tagName !== "STYLE").map((x) => x.textContent).join("");
    T.check(cid + ": a raw exception never reaches the owner", said() === noun + (k === "facts" ? "" : ": not available") + "Retry",
      said().slice(-160));
    now[k] = good;
    await press(c.querySelector('[data-act="retry"]'));
    T.check(cid + ": after a Retry that works the focus is in the card, not on the page body",
      id(cid).contains(d.activeElement) && !id(cid).querySelector('[data-act="retry"]'), at());
  }

  // ---- a refused save: the reason beside its control, announced --------------
  now.post = fail(500, "could not save — PermissionError: [Errno 13]");
  await press(id("mind-extra-toolbudget").querySelector(".set-chev"));     // the switches are behind it
  await press(id("mind-extra-toolbudget").querySelector(".tbsw"));
  const te = id("mind-extra-toolbudget").querySelector('[role="alert"]');
  T.check("tool budget: a refused switch says so in an alert, without the exception name",
    !!te && te.textContent === "Not saved: the dashboard hit an error", te && te.textContent);
  T.check("tool budget: ...and the switch, back on, has the focus", on(id("mind-extra-toolbudget").querySelector(".tbsw")) &&
    d.activeElement.getAttribute("aria-checked") === "true", at());
  now.post = { ok: true };

  // ---- Watchtower -------------------------------------------------------------
  const wt = () => id("mind-extra-watchtower");
  await w.watchtowerPanel(); await settle(w);
  T.check("watchtower: a fire from another year is dated with the year, on a 12-hour clock",
    /Dec 21, 2024, 4:10 PM/.test(wt().querySelector(".wt-fire").textContent), wt().querySelector(".wt-fire").textContent);
  T.check("watchtower: ...and so is a rule's last fire", /last Dec 21, 2024, 4:10 PM/.test(wt().querySelector(".wt-row").textContent), wt().querySelector(".wt-row").textContent);
  await press(wt().querySelector('[data-mute]'));
  T.check("watchtower: Mute redraws the card and keeps the focus on Mute", on(wt().querySelector("[data-mute]")), at());
  now.wt = Object.assign({}, WT, { rules: [WT.rules[1]] });
  await press(wt().querySelector("[data-del]"));
  T.check("watchtower: after a Delete the focus is still in the card", wt().contains(d.activeElement), at());
  now.wt = DEAD; await w.watchtowerPanel(); await settle(w);
  now.wt = WT; await press(wt().querySelector("button"));
  T.check("watchtower: Retry that works leaves the focus in the card", wt().contains(d.activeElement) && !!wt().querySelector(".wt-controls"), at());

  // ---- "What I know about you" -------------------------------------------------
  const ml = () => id("mind-extra-memlayer"), li = (n, act) => ml().querySelector('li[data-id="' + n + '"] [data-act="' + act + '"]');
  await press(li(8, "edit"));
  T.check("facts: Edit goes to the text", on(ml().querySelector('li[data-id="8"] [data-edit-text]')), at());
  await press(li(8, "cancel"));
  T.check("facts: Cancel goes back to that row's Edit", on(li(8, "edit")), at());

  // ---- Dictation ---------------------------------------------------------------
  const dc = () => id("mind-extra-dictation");
  const rm = Array.prototype.filter.call(dc().querySelectorAll("button"), (b) => /remove/i.test((b.getAttribute("aria-label") || "") + b.textContent + (b.title || "")))[0];
  T.check("(dictation has a Remove button)", !!rm);
  dc().querySelector("details.dcadv").open = true;      // where the button is
  if (rm) { now.post = { ok: true }; await press(rm); T.check("dictation: Remove leaves the focus in the card", dc().contains(d.activeElement), at()); }

  // ---- Memory ------------------------------------------------------------------
  w.renderMemoryPanel({}); await settle(w);
  const ml0 = id("mem-list"), rowBtn = (a, i) => ml0.querySelector("[data-" + a + '="' + i + '"]');
  T.check("memory: written by, with the year", /Dec 21, 2024, 4:10 PM/.test(ml0.textContent));
  T.check("memory: sizes have thousands separators", /1,420 \/ 2,000/.test(ml0.textContent));
  const banner = () => id("mem-banner").textContent, said = () => id("mem-say") ? id("mem-say").textContent : "";
  now.post = fail(500, "internal: PermissionError: [Errno 13]");
  await show(id("mem-add")); id("mem-add").value = "plays chess"; fire(id("mem-add"), "input"); id("mem-add").focus(); key(id("mem-add"), "Enter"); await settle(w);
  T.check("memory: a refused fact is back in the add field, focused, and the list is the stored one",
    id("mem-add").value === "plays chess" && on(id("mem-add")) && ml0.querySelectorAll(".mem-row").length === 2, [id("mem-add").value, at()]);
  T.check("memory: ...and the reason has no exception name, in an alert under the add row", said() === "Not saved: the dashboard hit an error." &&
    id("mem-say").getAttribute("role") === "alert" && id("mem-say").previousElementSibling === id("mem-add").closest(".mem-composer") && banner() === "", [said(), banner()]);
  id("mem-add").value = ""; fire(id("mem-add"), "input");
  now.post = DEAD;
  await press(rowBtn("edit", 1));
  const inp = () => ml0.querySelector('.mem-row[data-i="1"] input');
  inp().value = "lives in Oslo"; key(inp(), "Enter"); await settle(w);
  T.check("memory: a refused edit opens again with what was typed", !!inp() && inp().value === "lives in Oslo" && on(inp()) && /the dashboard did not answer/.test(said()) &&
    id("mem-say").previousElementSibling === inp().closest(".mem-row"), [said(), at()]);
  key(inp(), "Escape"); await settle(w);
  T.check("memory: Escape goes back to that fact's Edit, with the stored text", on(rowBtn("edit", 1)) && /lives in Paris/.test(ml0.textContent), at());
  now.post = { ok: true, etag: "e2", char_used: 1430 };
  await press(rowBtn("rm", 0));
  T.check("memory: Remove leaves the focus in the card", ml0.closest(".card").contains(d.activeElement), at());
  await press(ml0.querySelector('[data-open="notes.md"]'));
  T.check("memory: opening a file keeps the focus on its chip", on(ml0.querySelector('[data-open="notes.md"]')), at());
  now.post = fail(423, "locked"); mem["notes.md"].content = "hello";
  id("mem-ta").value = "hello world"; fire(id("mem-ta"), "input");
  now.post = fail(500, "disk full");
  await press(id("mem-save"));
  T.check("memory: a refused free-form save keeps every word", id("mem-ta").value === "hello world" && /Not saved: disk full\./.test(said()) &&
    id("mem-say").previousElementSibling === id("mem-ff-actions"), [id("mem-ta").value, said()]);
  now.post = { ok: true, etag: "f2" }; await press(id("mem-save"));
  T.check("memory: a stored one puts the focus in the text (Save goes away)", on(id("mem-ta")) && id("mem-ta").value === "hello world", at());
  now.list = DEAD; w.renderMemoryPanel({}); await settle(w);
  T.check("memory: no list is one quiet line and Retry", banner() === "Could not load your memory files: the dashboard did not answerRetry" && !!id("mem-retry"), banner());
  now.list = { ok: true, files: [{ name: "USER.md", last_writer: "user" }], trash: [], limits: {} };
  await press(id("mem-retry"));
  T.check("memory: Retry that works leaves the focus in the card", ml0.closest(".card").contains(d.activeElement), at());

  // ---- You-Model ---------------------------------------------------------------
  await w.youModelPanel(); await settle(w);
  const ym = () => id("mind-extra-youmodel"), sec = (s) => ym().querySelector('[data-file="GOALS.md"] ' + s);
  T.check("you-model: a card's date has the year", /updated Dec 21, 2024, 4:10 PM/.test(ym().textContent));
  T.check("you-model: sizes have thousands separators", /1,200 \/ 4,000/.test(ym().textContent));
  now.post = fail(500, "internal: OSError: [Errno 28]");
  sec(".ym-add input").value = "Run a marathon"; sec(".ym-add input").focus(); key(sec(".ym-add input"), "Enter"); await settle(w);
  T.check("you-model: a refused Add keeps the text, the focus, and gives the reason in that section",
    sec(".ym-add input").value === "Run a marathon" && on(sec(".ym-add input")) && !!sec("#ym-err") &&
    sec("#ym-err").textContent === "Not added: the dashboard hit an error." && sec("#ym-err").getAttribute("role") === "alert" && !sec("[data-addto]").disabled,
    [id("ym-err") && id("ym-err").textContent, at()]);
  ym().querySelector(".ym-ppl .nm").value = "Grace"; ym().querySelector(".ym-ppl .nt").value = "A colleague";
  now.post = DEAD; await press(id("ym-paddb"));
  T.check("you-model: a card that could not be created keeps both fields", ym().querySelector(".ym-ppl .nm").value === "Grace" && ym().querySelector(".ym-ppl .nt").value === "A colleague" &&
    id("ym-people").querySelector("#ym-err").textContent === "Could not create the card: the dashboard did not answer.", id("ym-err").textContent);
  now.post = { ok: true };
  sec(".ym-add input").focus(); key(sec(".ym-add input"), "Enter"); await settle(w);
  T.check("you-model: a stored Add empties its own field, keeps the others, and stays there",
    sec(".ym-add input").value === "" && ym().querySelector(".ym-ppl .nm").value === "Grace" && on(sec(".ym-add input")) && id("ym-err").textContent === "", at());
  const E1 = () => sec('[data-i="1"] [data-edit]');
  await press(E1()); sec('[data-i="1"] input').value = "Learn Finnish"; now.post = fail(500, "disk full");
  key(sec('[data-i="1"] input'), "Enter"); await settle(w);
  T.check("you-model: a refused edit stays open with what was typed", !!sec('[data-i="1"] input') && sec('[data-i="1"] input').value === "Learn Finnish" &&
    /Could not save GOALS\.md: disk full\./.test(id("ym-err").textContent), id("ym-err").textContent);
  key(sec('[data-i="1"] input'), "Escape"); await settle(w);
  T.check("you-model: Escape goes back to that entry's Edit", on(E1()), at());
  await press(E1()); sec('[data-i="1"] input').value = "Learn Danish"; now.post = fail(409, "conflict");
  key(sec('[data-i="1"] input'), "Enter"); await settle(w);
  T.check("you-model: after a conflict the typed text is in that entry's editor, and the card says so",
    sec('[data-i="1"] input').value === "Learn Danish" && /updated GOALS\.md meanwhile.*Your text is still in its editor, not saved yet\./.test(id("ym-err").textContent), id("ym-err").textContent);
  now.post = { ok: true }; now.ym = Object.assign(YM(), { people: [] });
  await press(ym().querySelector("[data-pdel]"));
  T.check("you-model: deleting the last card leaves the focus on the name field", on(ym().querySelector(".ym-ppl .nm")), at());
  now.ym = { __status: 500, body: { error: "internal: KeyError" } }; await w.youModelPanel(); await settle(w);
  T.check("you-model: a 500 is one line and Retry, not an empty model", ym().querySelector(".body").textContent === "Could not load your modelRetry", ym().querySelector(".body").textContent);
  now.ym = YM(); await press(id("ym-retry"));
  T.check("you-model: Retry that works leaves the focus in the card", ym().contains(d.activeElement) && !!sec(".ym-add"), at());

  // ---- shared shapes -------------------------------------------------------------
  const H13 = [["watchtower", wt().querySelector(".wt-band")], ["facts", ml().querySelector(".mlh3")], ["dictation", dc().querySelector(".dch3")], ["you-model", ym().querySelector(".ym-sechead .lbl")]];
  for (const [n, el] of H13) T.check(n + ": a section heading is 13px, 500", css(w, el, "font-size") === "13px" && css(w, el, "font-weight") === "500", [css(w, el, "font-size"), css(w, el, "font-weight")]);
  for (const [n, el] of [["watchtower", wt().querySelector(".wt-hint>span")], ["facts", ml().querySelector(".mlfoot>span")], ["you-model", ym().querySelector(".ym-hint")], ["dictation", dc().querySelector(".dcfoot>span")], ["tool budget", id("mind-extra-toolbudget").querySelector(".tbfoot>span")]])
    T.check(n + ": notes stop at 72ch", css(w, el, "max-width") === "72ch", [!!el, css(w, el, "max-width")]);
  for (const [n, el] of [["you-model button", ym().querySelector(".ym-btn")], ["you-model onboarding", id("ym-onboard")], ["memory button", id("mem-addb")]])
    T.check(n + ": 32px to the eye, 40px to the pointer", css(w, el, "inset", "::after") === "-5px 0" && css(w, el, "position") === "relative", css(w, el, "inset", "::after"));
  for (const f of ["aux_watchtower.js", "aux_memory.js", "aux_youmodel.js", "aux_memlayer.js", "aux_toolbudget.js", "aux_promptbudget.js", "aux_dictation.js", "aux_quickask.js"])
    T.check(f + ": no faint fill under a glyph", !/<(?:path|circle|rect)[^>]*opacity="\.(?:1|2)\d*"/.test(src(f)));
  T.check("no page error", w.__errors.filter((e) => !/network down/.test(String(e))).length === 0, w.__errors.map(String));

  await quickAsk();
  T.done();
})().catch(function (e) { console.log("  FAIL crashed: " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });

// ---- Quick Ask --------------------------------------------------------------------
async function popover(st, routes) {
  const w = createWindow({ html: '<!doctype html><html><head></head><body><div id="qa"></div></body></html>', width: 380, height: 460 });
  w.__HERMES_QUICKASK__ = true;
  w.hermesMd = { render: (s) => "<p>" + String(s).replace(/</g, "&lt;") + "</p>" };
  w.__routes = Object.assign({
    "/api/health": () => ({ ok: true, model_online: !!st.online }),
    "/api/models": () => Object.assign({ active: "org/M", models: [{ id: "org/M", label: "Test 9B" }] }, st.models || {}),
    "/api/claude/escalate": { enabled: true }, "/api/update/check": { update_available: false },
    "/api/history": { messages: st.history || [] },
    "/api/clip/actions": { ok: true, actions: { rewrite: { label: "Rewrite", opts: [] } } }
  }, routes || {});
  w.__run(src("aux_quickask.js"), "aux_quickask.js"); await w.__tick(20);
  return w;
}
async function quickAsk() {
  const words = (el) => (el ? el.textContent : "").replace(/\s+/g, " ").trim();
  const text = (w, s) => words(w.document.querySelector(s));
  const send = async (w, t) => { const i = w.document.querySelector("#qa-in"); i.value = t; i.dispatchEvent(new w.Event("input", { bubbles: true })); await w.__tick(4); w.__click(w.document.querySelector("#qa-go")); await w.__tick(20); };

  const poll = { state: "approval", done: false, status: "running terminal", text: "", approval: { command: "ls", approval_id: "A1" } };
  let stop = { ok: false }, answer = null;
  const R = { "/api/chat": { ok: true, job: "J1" }, "/api/chat/poll": () => poll, "/api/chat/stop": () => stop,
    "/api/chat/approve": () => new Promise((r) => { answer = r; }) };
  let w = await popover({ online: true }, R);
  await send(w, "list it");
  const btns = () => Array.prototype.map.call(w.document.querySelectorAll(".qa-appr button"), (b) => b.disabled).join();
  T.check("(a card with Approve, Deny and the main-window link)", btns() === "false,false,false", btns());
  w.__click(w.document.querySelector("#qa-go")); await w.__tick(20);
  T.check("a refused Stop: the reason, and the card answers again", /could not be told to stop/.test(text(w, "#qa-th")) && btns() === "false,false,false", btns());
  w.__flushTimers(2); await new Promise((r) => setTimeout(r, 520));   // Approve waits half a second (t_approve_hold.py)
  w.__click(w.document.querySelector(".qa-appr .row button.ok")); await w.__tick(4);
  T.check("(its own answer is on the way: Approve and Deny are off)", btns() === "true,true,false", btns());
  w.__click(w.document.querySelector("#qa-go")); await w.__tick(20);
  T.check("a refused Stop then does not open a card whose answer is still out", btns() === "true,true,false", btns());
  answer({ ok: false }); await w.__tick(20);
  T.check("...the refused answer does", btns() === "false,false,false" && !w.document.querySelector("[data-answering]"), btns());
  const b0 = w.document.querySelector(".qa-appr .row button");
  T.check("Approve and Deny: 32px to the eye, 40px to the pointer", css(w, b0, "inset", "::after") === "-5px 0" && css(w, b0, "position") === "relative", css(w, b0, "inset", "::after"));

  // a clip action while the model is on its way up
  const clip = async (st) => {
    const q = await popover(st, { "/api/clip/transform": { ok: false, error: "model_offline" } });
    const i = q.document.querySelector("#qa-in"); i.value = "Some words"; i.dispatchEvent(new q.Event("input", { bubbles: true })); await q.__tick(4);
    const c = Array.prototype.find.call(q.document.querySelectorAll("button.qa-chip"), (b) => /rewrite/i.test(b.textContent));
    q.__click(c); await q.__tick(20); return q;
  };
  w = await clip({ online: false, models: { starting: true, server: "starting" } });
  if (!/starting/.test(text(w, ".qa-model"))) T.check("(the strip says starting)", false, text(w, ".qa-model"));
  T.check("starting: it says so and offers no second start", text(w, ".qa-line.err") === "The local model is still starting. Try again in a moment." && !w.document.querySelector(".qa-line.err button"), text(w, "#qa-th"));
  w = await clip({ online: false, models: { idle_suspended: true } });
  T.check("asleep: unchanged, with Wake it", text(w, ".qa-line.err") === "The local model is asleep.Wake it", text(w, ".qa-line.err"));

  w = await popover({ online: true, history: [{ role: "bot", text: "Yes.", ts: OLD, deep: { model: "sonnet", ms: 2000 } }] });
  T.check("a Claude answer from another year carries its date", /2\.0s · Dec 21, 2024, 4:10 PM/.test(text(w, ".qa-deep .meta")), text(w, ".qa-deep .meta"));
  w = await popover({ online: true }, { "/api/claude/think": { __status: 500, body: { ok: false, error: "internal: KeyError: 'task'" } } });
  w.document.querySelector("#qa-in").value = "Is this wise?";
  const ask = Array.prototype.find.call(w.document.querySelectorAll("button"), (b) => /ask claude/i.test(b.textContent));
  if (ask) { w.__click(ask); await w.__tick(20); }
  T.check("a failed Claude call shows no exception name", !!ask && /Claude could not answer this\./.test(text(w, ".qa-deep .bd")) && !/KeyError/.test(text(w, "#qa-th")), text(w, ".qa-deep"));
}
