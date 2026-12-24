// Settings › Models (settings audit, 2026-12-21): "Tools it can use" (the
// prompt budget), "Long tool results" (the tool output budget) and "Long
// conversations" (context and compaction); and Settings › Dictation.
//
//   * the four cards stand there at once: neither a slow card before them nor
//     the page's own clear-out of mind-extra-* leaves a gap, or takes the
//     keyboard from the field being typed in
//   * Context: the knobs are the shell's rows; the preview follows what is
//     typed, says nothing for a value the server would refuse, and cuts tokens
//     as Hermes does; typing while a save is out is kept, mid-number too
//   * Tool budget: capping off is said and drawn; a switch's result is under it
//   * Prompt budget: a result that is no warning is not amber
//   * the three rows: a segment saves at once and sends that one thing; what
//     came of it is in the row; the folds start closed, live through a repaint
//     and never lose what is half typed
//   * Dictation: the history row (date, app, count, the whole text), one
//     double-click takes one row, "Saved" beside what was saved, rules on
//     their way are not replaced by another setting's re-read
//   * all four: "Could not load", "Not saved: <why>", one foot line, one mark
//     for the chosen option
//
// The REAL index.html, expand.js and aux_*.js on the mini DOM; every request is
// answered by a route table.
"use strict";
const cp = require("child_process"), path = require("path");
const { bootDashboard, computedValue, harness } = require("./_a11y_dom.js");
const T = harness("settings budgets");
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const css = (w, el, p, pseudo) => { const r = el && computedValue(w, el, p, pseudo || null, { width: 1440 }); return r ? r.value : "(unset)"; };
const settle = async (w) => { for (let i = 0; i < 8; i++) await w.__tick(); };
const clone = (o) => JSON.parse(JSON.stringify(o));
const DEAD = { __reject: "network down" };
const BOOM = { __status: 500, body: { ok: false, error: "internal: KeyError: 'settings'" } };
const text = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "(none)");
// an open gate: a route that answers only when the test says so
const gate = () => { let open; const p = new Promise((r) => { open = r; }); return { p, open }; };

const CAPS = { skills: { total: 1, categories: [], items: [] }, memory: { count: 0, facts: [] }, insights: { sessions: 1, tool_calls: 1, platforms: [], daily: [] } };
const PB = { ok: true, profile: "full", current: { est_tokens: 18000, est_seconds: 22.9, tool_count: 3, tools_json_bytes: 9000 }, prompt_size: {},
  toolsets: [{ key: "file", label: "Files", bytes: 4000, tools: 2, enabled: true }, { key: "browser", label: "Browser", bytes: 5000, tools: 1, enabled: true }],
  lean_profile: ["file"], focused_profile: ["file"], restart_note: "New conversations pick this up immediately.",
  profiles: [{ key: "full", label: "Full", est_tokens: 18000, est_seconds: 22.9 }, { key: "focused", label: "Focused", est_tokens: 12000, est_seconds: 16.8, pct_saved: 35 }] };
const TB = { ok: true, installed: true, enabled_in_config: true, restart_required: false,
  settings: { enabled: true, max_chars: 24000, spill: false }, est_tokens: 6667, pct_window: 10.2,
  choices: [{ chars: 12000, est_tokens: 3333, pct_window: 5.1 }, { chars: 24000, est_tokens: 6667, pct_window: 10.2 }],
  stats: { today: { calls: 0 }, last: null }, observed: true };
const CX = { ok: true, values: { threshold: 0.5, target_ratio: 0.2, protect_last_n: 20, protect_first_n: 3 },
  limits: { threshold: { min: 0.1, max: 0.95 }, target_ratio: { min: 0.05, max: 0.9 }, protect_last_n: { min: 1, max: 200 }, protect_first_n: { min: 0, max: 50 } },
  window: 262144, compact_rule: { min_tokens: 64000, small_window_ratio: 0.85 }, applies_to: "new conversations", aux: { effective: "the main model", inherits_main: true } };
const SAID = "This is what was dictated, " + "word after word ".repeat(12) + "to the very end.";
const DC = { ok: true, running: true, install: { built: true }, status: {}, today: { mean_ms: 1200 },
  recent: [{ ts: Math.floor(new Date(2024, 10, 12, 18, 5).getTime() / 1000), app: "Slack", words: 20, mode: "rules", text: SAID },
    { ts: Math.floor(Date.now() / 1000), app: "Notes", words: 3, mode: "rules", text: "Three short words" }],
  settings: { cleanup: "rules", keep_history: true, dictionary: { teh: "the", hermez: "Hermes", wen: "when" }, app_styles: {} } };

async function scenario(name, fn) {
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}

// now = the answer of each route; now.post answers every POST
async function open(over, opts) {
  opts = opts || {};
  const now = Object.assign({ pb: PB, tb: TB, cx: CX, recent: { ok: true, turns: [] }, dc: DC, post: { ok: true }, mind: {} }, over);
  const posts = [];
  const route = (k) => async function (u, init) {
    if (init.method === "POST") { posts.push([u, JSON.parse(init.body)]); return typeof now.post === "function" ? now.post(u, posts[posts.length - 1][1]) : now.post; }
    return typeof now[k] === "function" ? now[k](u) : now[k];
  };
  const w = await bootDashboard({ repo: REPO,
    aux: ["expand.js", "aux_watchtower.js", "aux_settings_shell.js"].concat(opts.first ? ["(first)"] : [], ["aux_promptbudget.js", "aux_toolbudget.js", "aux_context.js", "aux_dictation.js"]),
    // a card earlier in the chain whose read never comes back in time
    auxSource: { "(first)": opts.first || "" },
    before: (win) => { delete win.toast; },
    routes: { "/api/capabilities": CAPS, "/api/mind_extra": route("mind"), "/api/prompt/budget": route("pb"), "/api/tool/budget": route("tb"),
      "/api/context/compression": route("cx"), "/api/context/recent": route("recent"),
      "/api/dictation": route("dc"), "/api/dictation/settings": route("dc") } });
  const d = w.document;
  w.confirm = () => true;
  w.__run("setView('mind')"); await settle(w); w.settingsShow("sec-models"); await settle(w);
  const card = (k) => d.getElementById("mind-extra-" + k);
  const h = { w, d, now, posts, card, q: (k, s) => card(k) && card(k).querySelector(s), all: (k, s) => Array.from(card(k) ? card(k).querySelectorAll(s) : []),
    type(el, v) { el.value = v; el.dispatchEvent(new w.Event("input", { bubbles: true })); },
    // the row: its choices, its words, and the chevron that opens the rest
    seg: (k, v) => card(k).querySelector('.set-seg [data-seg="' + v + '"]'), segs: (k) => Array.from(card(k).querySelectorAll('.set-seg [role="radio"]')),
    on: (k) => h.segs(k).filter((b) => b.getAttribute("aria-checked") === "true").map((b) => b.textContent).join(),
    line: (k) => text(card(k).querySelector(".set-row-text")).slice(text(card(k).querySelector("h2")).length).trim(),
    async pick(k, v) { w.__click(h.seg(k, v)); await settle(w); },
    async fold(k) { w.__click(card(k).querySelector(".set-chev")); await settle(w); } };
  return h;
}
const FOUR = ["promptbudget", "toolbudget", "context", "dictation"];
// Keys go to whatever has the focus: a field that was selected is replaced by
// the first of them, as in a browser; with nothing focused they are lost.
function typeKeys(w, chars) {
  let p = w.document.createElement("input"); while (!Object.prototype.hasOwnProperty.call(p, "select")) p = Object.getPrototypeOf(p);
  p.select = function () { this.__sel = true; };
  for (const c of chars) {
    const a = w.document.activeElement; if (a.tagName !== "INPUT") continue;
    a.value = a.__sel ? c : a.value + c; a.__sel = false;
    a.dispatchEvent(new w.Event("input", { bubbles: true }));
  }
}

(async function main() {
  // ---- models-4: all four are there at once -------------------------------
  await scenario("cards at once", async function () {
    const never = gate();
    const h = await open({ pb: () => never.p }, { first: "(function(){var p=window.mindExtras;window.mindExtras=async function(){if(p)await p();await new Promise(function(){});};})();" });
    T.check("a card before them that never comes back holds none of the four", FOUR.every((k) => !!h.card(k)), FOUR.filter((k) => !h.card(k)).join(" "));
    T.check("...the slow one says Loading", /Loading/.test(text(h.card("promptbudget"))), text(h.card("promptbudget")));
    T.check("...and the ones after it are filled in", !!h.q("toolbudget", ".set-seg") && !!h.q("context", 'input[data-k="threshold"]') && !!h.q("dictation", 'button[data-seg="rules"]'));
    T.check("one failing earlier card does not stop them", await (async () => {
      const b = await open({}, { first: "window.mindExtras=function(){throw new Error('boom');};" });
      return FOUR.every((k) => !!b.card(k)); })());
  });
  await scenario("cards kept", async function () {
    const slow = gate();
    const h = await open({ mind: () => slow.p });
    T.check("the cards do not wait for the page's own read", FOUR.every((k) => !!h.card(k)), FOUR.filter((k) => !h.card(k)).join(" "));
    slow.open({}); await settle(h.w);
    T.check("...and stay when that read clears the page's extra cards", FOUR.every((k) => !!h.card(k)) && !!h.q("toolbudget", ".set-seg"), FOUR.filter((k) => !h.card(k)).join(" "));
    T.check("...once each", FOUR.every((k) => h.d.querySelectorAll("#mind-extra-" + k).length === 1));
  });
  await scenario("cards kept, keyboard", async function () {
    // the page's read comes in while `sel` has the focus; `meanwhile` runs first
    const cleared = async (k, sel, chars, meanwhile) => {
      const slow = gate(), h = await open({ mind: () => slow.p });
      if (k === "dictation") { h.w.settingsShow("sec-dictation"); await settle(h.w); h.q(k, "details.dcadv").open = true; }
      else if (!/data-seg/.test(sel)) await h.fold(k);       // behind the chevron
      const at = h.q(k, sel); at.focus(); if (chars) { at.value = ""; typeKeys(h.w, chars); }
      if (meanwhile) meanwhile(h);
      // what the panel looks like before the shell's next frame has sorted it
      let order = null; const mo = new h.w.MutationObserver(() => { queueMicrotask(() => { order = order || Array.from(h.card(k).parentNode.children).map((x) => x.id.replace("mind-extra-", "") || (x.hasAttribute("data-legacy-slot") ? "|" : "")).join(" ").trim(); }); });
      mo.observe(h.card(k).parentNode, { childList: true });
      slow.open({}); await settle(h.w); mo.disconnect();
      return Object.assign(h, { at, order });
    };
    let h = await cleared("dictation", 'input[data-dict="to"]', "half a rep"); typeKeys(h.w, "lacement");
    T.check("Dictation: a row being typed in goes on where it was", h.q("dictation", 'input[data-dict="to"]').value === "half a replacement" && h.d.activeElement === h.q("dictation", 'input[data-dict="to"]'), [h.q("dictation", 'input[data-dict="to"]').value, h.d.activeElement.tagName]);
    T.check("...in the same field, caret and all", h.d.activeElement === h.at);
    T.check("...and the card goes back before the shell's slot", /^dictation \|$/.test(h.order), h.order);
    h = await cleared("context", 'input[data-k="protect_last_n"]', "3"); typeKeys(h.w, "5");
    T.check("...and the cards of one page go back in their order", /^promptbudget toolbudget context \|$/.test(h.order), h.order);
    T.check("Context: so does a number", h.q("context", 'input[data-k="protect_last_n"]').value === "35" && h.d.activeElement === h.at, h.q("context", 'input[data-k="protect_last_n"]').value);
    for (const [k, sel] of [["promptbudget", 'button[data-seg="focused"]'], ["promptbudget", 'input[data-ts="file"]'], ["toolbudget", 'button.tbsw[data-act="spill"]']]) {
      h = await cleared(k, sel);
      T.check(k + ": the control keeps the focus", h.d.activeElement === h.q(k, sel) && h.q(k, sel) === h.at, h.d.activeElement.tagName);
    }
    h = await cleared("context", 'input[data-k="threshold"]', "", (x) => x.q("context", 'input[data-k="threshold"]').blur());
    T.check("a field the owner had left is not given the focus back", h.d.activeElement === h.d.body, h.d.activeElement.outerHTML.slice(0, 80));
    h = await cleared("context", 'input[data-k="threshold"]', "", (x) => x.d.getElementById("set-search").focus());
    T.check("...nor is it taken from anywhere else", h.d.activeElement === h.d.getElementById("set-search"), h.d.activeElement.id);
  });

  // ---- models-7, 8, 27: Context & compaction ------------------------------
  await scenario("context", async function () {
    const h = await open(), pre = () => ["threshold", "target_ratio"].map((k) => text(h.q("context", '[data-pre="' + k + '"]')));
    const field = (k) => h.q("context", 'input[data-k="' + k + '"]');
    await h.fold("context");
    const rows = h.all("context", ".cxknobs>.set-row");
    T.check("the four knobs are the shell's rows, words left and field right", rows.length === 4 && rows.every((r) => r.children.length === 2 &&
      r.children[0].classList.contains("set-row-text") && r.children[1].tagName === "INPUT"), rows.length);
    T.check("...without a box of their own", rows.length === 4 && rows.every((r) => !/solid/.test(css(h.w, r, "border-left")) && css(h.w, r, "border-radius") !== "12px"));
    T.check("...all fields one width", new Set(["threshold", "target_ratio", "protect_last_n", "protect_first_n"].map((k) => css(h.w, field(k), "width"))).size === 1 && css(h.w, field("threshold"), "width") === "92px", css(h.w, field("threshold"), "width"));
    T.check("the preview is where Hermes compacts, and what is left of it", pre().join("|") === "Compacts at 131,072 tokens|About 26,214 tokens of summary", pre());
    h.type(field("threshold"), "0.7");
    T.check("typing 0.7 moves both, no repaint, and cuts tokens as Hermes does (183,500, never 183,501)", pre().join("|") === "Compacts at 183,500 tokens|About 36,700 tokens of summary", pre());
    h.type(field("threshold"), "0.2");
    T.check("a number below Hermes' own minimum previews the minimum, and says whose it is", pre().join("|") === "Compacts at 64,000 tokens, the earliest Hermes allows with this window|About 12,800 tokens of summary", pre());
    h.type(field("threshold"), "7");
    T.check("a value out of range previews nothing", pre().join("|") === "|", pre());
    h.type(field("threshold"), "");
    T.check("...and neither does an empty field", pre().join("|") === "|", pre());
    h.type(field("threshold"), "7");
    h.now.post = { __status: 400, body: { ok: false, error: "\"Compact at\" must be between 0.1 and 0.95 (got 7.0)" } };
    h.w.__click(h.q("context", 'button[data-act="apply"]') || h.all("context", "button").pop()); await settle(h.w);
    T.check("after the refusal the value stays and there is still no impossible number", field("threshold").value === "7" && pre().join("|") === "|" && !/1,835,008/.test(text(h.card("context"))), pre());
    T.check("...with the reason", /^Not saved: "Compact at" must be/.test(text(h.q("context", ".cxerr") || h.q("context", '[role="alert"]'))));

    const held = gate();
    h.now.post = () => held.p;
    h.type(field("threshold"), "0.7");
    h.w.__click(h.q("context", 'button[data-act="apply"]') || h.all("context", "button").pop()); await settle(h.w);
    h.type(field("protect_last_n"), "35");
    const after = Object.assign(clone(CX), { values: { threshold: 0.7, target_ratio: 0.2, protect_last_n: 20, protect_first_n: 3 } });
    held.open({ ok: true, changed: true, before: CX.values, after: after.values, compression: after }); await settle(h.w);
    T.check("a field typed in while the save was out keeps what was typed", field("protect_last_n").value === "35" && field("threshold").value === "0.7", field("protect_last_n").value);
    // one digit before the answer, one after it, for both answers
    for (const [name, answer] of [["saved", { ok: true, changed: true, before: CX.values, after: after.values, compression: after }], ["refused", BOOM]]) {
      const out = gate(); h.now.post = () => out.p;
      h.type(field("threshold"), "0.7"); h.w.__click(h.q("context", 'button[data-act="apply"]')); await settle(h.w);
      const f = field("protect_last_n"); f.focus(); f.value = ""; typeKeys(h.w, "4");
      out.open(answer); await settle(h.w); typeKeys(h.w, "2");
      T.check("a number half typed when the answer comes goes on (" + name + ")", field("protect_last_n").value === "42" && h.d.activeElement === f && field("protect_last_n") === f, field("protect_last_n").value);
      T.check("...and is what the next Apply sends (" + name + ")", (h.w.__click(h.q("context", 'button[data-act="apply"]')), await settle(h.w), h.posts[h.posts.length - 1][1].protect_last_n === 42), h.posts[h.posts.length - 1]);
      f.blur();
    }
    h.now.post = { ok: true, changed: true, before: CX.values, after: after.values, compression: after };
    field("protect_last_n").focus(); h.w.hermesContext.state.edits = {}; h.w.hermesContext.paint();
    T.check("a focused field nobody typed in shows what is stored", field("protect_last_n").value === "20", field("protect_last_n").value);
    h.w.__click(h.q("context", 'button[data-act="apply"]')); await settle(h.w);
    T.check("the result is announced", (h.q("context", ".cxres") || { getAttribute() {} }).getAttribute("role") === "status");
    h.now.post = BOOM;
    h.w.__click(h.q("context", 'button[data-act="apply"]') || h.all("context", "button").pop()); await settle(h.w);
    T.check("a server error reads as one", text(h.q("context", ".cxerr") || h.q("context", '[role="alert"]')) === "Not saved: the dashboard hit an error", text(h.q("context", '[role="alert"]')));
  });

  // ---- models-5, 6, 25 and the notes: Tool output budget -------------------
  await scenario("tool budget", async function () {
    const off = clone(TB); off.settings.enabled = false;
    let h = await open({ tb: off });
    T.check("capping off, nothing counted: the card claims no check", text(h.q("toolbudget", ".tbsave")) === "Shortening is off, so results are not measured.", text(h.q("toolbudget", ".tbsave")));
    const seg = h.q("toolbudget", ".set-seg"), other = h.segs("toolbudget").find((x) => x.getAttribute("aria-checked") !== "true");
    T.check("...the sizes look disabled: faint words, a hairline, no pointer", css(h.w, other, "color") === "var(--faint)" && css(h.w, seg, "border-color") === "var(--hairline)" && css(h.w, other, "cursor") === "default",
      [css(h.w, other, "color"), css(h.w, seg, "border-color"), css(h.w, other, "cursor")]);
    T.check("...not by fading the group", !/^0?\./.test(css(h.w, seg, "opacity")));
    await h.pick("toolbudget", 12000);
    T.check("...pressing one does nothing, and the row says why", h.posts.length === 0 && h.line("toolbudget") === "Switched off, so every result goes into the conversation in full.", [h.posts, h.line("toolbudget")]);
    const some = clone(off); some.stats.today = { calls: 14, chars_in: 1221000, chars_out: 320000, tokens_saved: 250277, spilled: 9 };
    h = await open({ tb: some });
    T.check("...but what was trimmed earlier today keeps its figures", /14 tool calls/.test(text(h.q("toolbudget", ".tbsave"))), text(h.q("toolbudget", ".tbsave")));

    h = await open();
    T.check("capping on: the line that says all is well stands", /Nothing was shortened today/.test(text(h.q("toolbudget", ".tbsave"))));
    const next = clone(TB); next.settings.max_chars = 12000; h.now.post = next;
    await h.pick("toolbudget", 12000);
    T.check("a change is confirmed in the row", h.line("toolbudget") === "Saved. The next tool result is cut at 12k characters." && !!h.q("toolbudget", '.set-row-sub[role="status"]') && h.on("toolbudget") === "12k", h.line("toolbudget"));
    h.now.post = BOOM; await h.fold("toolbudget");
    h.w.__click(h.q("toolbudget", 'button.tbsw[data-act="spill"]')); await settle(h.w);
    T.check("a server error reads as one, under its switch", text(h.q("toolbudget", ".tbrow+.tberr")) === "Not saved: the dashboard hit an error", text(h.q("toolbudget", ".tberr")));
    h.now.post = DEAD;
    h.w.__click(h.q("toolbudget", 'button.tbsw[data-act="spill"]')); await settle(h.w);
    T.check("no answer: Not saved, and why", text(h.q("toolbudget", ".tberr")) === "Not saved: the dashboard did not answer", text(h.q("toolbudget", ".tberr")));
    T.check("...and in the row, which is where the alert is", h.line("toolbudget") === "Not saved: the dashboard did not answer" && h.all("toolbudget", '[role="alert"]').length === 1, h.line("toolbudget"));
  });

  // ---- models-13, 22: Prompt budget ----------------------------------------
  await scenario("prompt budget", async function () {
    const h = await open(), apply = async () => { h.w.__click(h.q("promptbudget", 'button[data-act="apply"]')); await settle(h.w); };
    await h.fold("promptbudget");
    const tick = async (key) => { h.w.__click(h.q("promptbudget", 'button[data-set="' + key + '"]')); await settle(h.w); };
    T.check("nothing ticked anew: Apply is off", h.q("promptbudget", 'button[data-act="apply"]').disabled === true);
    h.now.post = DEAD; await tick("focused"); await apply();
    T.check("no answer: Not saved, and why", text(h.q("promptbudget", ".pberr")) === "Not saved: the dashboard did not answer", text(h.q("promptbudget", ".pberr")));
    T.check("...with the ticks as they were made", h.q("promptbudget", 'input[data-ts="file"]').checked && !h.q("promptbudget", 'input[data-ts="browser"]').checked);
    T.check("...and the focus still on Apply", h.d.activeElement === h.q("promptbudget", 'button[data-act="apply"]'), h.d.activeElement.tagName);
    h.now.post = BOOM; await apply();
    T.check("a server error reads as one", text(h.q("promptbudget", ".pberr")) === "Not saved: the dashboard hit an error", text(h.q("promptbudget", ".pberr")));
    const small = Object.assign(clone(PB), { profile: "focused" }); small.toolsets[1].enabled = false;
    h.now.post = { ok: true, changed: true, before: PB.current, after: PB.profiles[1], budget: small };
    await apply();
    const note = h.all("promptbudget", "p").find((p) => /New conversations pick this up/.test(p.textContent));
    T.check("a result that asks for nothing is muted, not amber", css(h.w, note, "color") === "var(--muted)", css(h.w, note, "color"));
    T.check("...and announced", !!(note && note.closest('[role="status"]')));
    h.now.post = { ok: true, changed: true, restarted: true, before: PB.profiles[1], after: PB.current, budget: PB };
    const restart = h.q("promptbudget", "input[data-restart]"); restart.checked = true; restart.dispatchEvent(new h.w.Event("change", { bubbles: true }));
    let asked = 0; h.w.confirm = () => { asked++; return false; };
    await tick("full"); const before = h.posts.length; await apply();
    T.check("a restart is asked for first, and No sends nothing", asked === 1 && h.posts.length === before, [asked, h.posts.length - before]);
    h.w.confirm = () => true;
    const out = gate(), answer = h.now.post; h.now.post = () => out.p; await apply();
    const busy = h.q("promptbudget", 'button[data-act="apply"]');
    T.check("Apply under way keeps the focus and does not send twice", text(busy) === "Applying…" && h.d.activeElement === busy && (h.w.__click(busy), await settle(h.w), h.posts.length === before + 1), [text(busy), h.d.activeElement.tagName]);
    out.open(answer); await settle(h.w);
    T.check("...Yes sends it with the choice", JSON.stringify(h.posts[h.posts.length - 1][1]) === '{"profile":"full","restart":true}', h.posts[h.posts.length - 1]);
    const done = h.all("promptbudget", "p").find((p) => /service was restarted/.test(p.textContent));
    T.check("the same for a restart that worked", css(h.w, done, "color") === "var(--muted)", css(h.w, done, "color"));
  });

  // ---- the three rows (Models, second pass) ----------------------------------
  const PB3 = Object.assign(clone(PB), { lean_profile: ["file"], focused_profile: [], profile_order: ["full", "lean", "focused"],
    profiles: [PB.profiles[0], { key: "lean", label: "Balanced", est_tokens: 15000, est_seconds: 20 }, PB.profiles[1]] });
  const HOW = [["promptbudget", "Tools it can use", "first", "lean", { profile: "lean" }], ["toolbudget", "Long tool results", "mid", 12000, { max_chars: 12000 }],
    ["context", "Long conversations", "last", 0.65, { threshold: 0.65 }]];
  const visible = (h, k) => h.all(k, "button,input,select,summary").filter((el) => !(el.closest(".set-fold") || {}).hidden);
  await scenario("rows", async function () {
    const h = await open({ pb: PB3 });
    const key = (el, k, more) => el.dispatchEvent(new h.w.KeyboardEvent("keydown", Object.assign({ key: k, bubbles: true, cancelable: true }, more)));
    for (const [k, name, join, other, body] of HOW) {
      const chev = h.q(k, ".set-chev"), fold = h.d.getElementById(chev.getAttribute("aria-controls"));
      T.check(k + ": a row, named by its heading, joined to the next", text(h.q(k, ".set-one h2")) === name && h.all(k, "h2").length === 1 && h.card(k).getAttribute("data-join") === join, h.card(k).getAttribute("data-join"));
      T.check(k + ": closed, there is nothing to press but the choices and the chevron", fold.hidden && chev.getAttribute("aria-expanded") === "false" && chev.getAttribute("aria-label") === "More about " + name && visible(h, k).length === h.segs(k).length + 1, visible(h, k).length);
      T.check(k + ": the choices are a named group with one tab stop, on the chosen one", h.q(k, ".set-seg").getAttribute("role") === "radiogroup" && h.q(k, ".set-seg").getAttribute("aria-label") === name &&
        h.segs(k).filter((b) => b.tabIndex === 0).length === 1 && h.segs(k).find((b) => b.tabIndex === 0).getAttribute("aria-checked") === "true");
      const was = h.on(k), all = h.segs(k); all[0].focus();
      key(all[0], "End"); const end = h.d.activeElement === all[all.length - 1]; key(h.d.activeElement, "Home"); const home = h.d.activeElement === all[0]; key(all[0], "ArrowRight"); await settle(h.w);
      const held = new h.w.KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true, cancelable: true }); h.d.activeElement.dispatchEvent(held); await settle(h.w);
      T.check(k + ": arrows, Home and End move the focus and save nothing; a held Enter picks nothing", end && home && h.d.activeElement === h.segs(k)[1] && h.on(k) === was && h.posts.length === 0 && held.defaultPrevented, [end, home, h.posts]);
      h.d.activeElement.blur();

      // one save at a time, and what was picked is what is shown meanwhile
      const out = gate(); h.now.post = () => out.p;
      h.w.__click(h.seg(k, other)); await settle(h.w);
      T.check(k + ": a pick saves at once and sends that one thing", h.posts.length === 1 && JSON.stringify(h.posts[0][1]) === JSON.stringify(body), h.posts);
      T.check(k + ": meanwhile the row says so, with the pick shown and focused", h.line(k) === "Saving…" && !!h.q(k, '.set-row-sub[role="status"]') && h.seg(k, other).getAttribute("aria-checked") === "true" && h.d.activeElement === h.seg(k, other), h.line(k));
      h.w.__click(h.segs(k)[0] === h.seg(k, other) ? h.segs(k)[1] : h.segs(k)[0]); await settle(h.w);
      T.check(k + ": a second pick is not sent", h.posts.length === 1, h.posts.length);
      h.seg(k, other).focus(); out.open({ __status: 409, body: { ok: false, error: "config.yaml has <img src=x> on line 3" } }); await settle(h.w);
      T.check(k + ": refused: the choice goes back and the row says why, as text", h.on(k) === was && h.line(k) === "Not saved: config.yaml has <img src=x> on line 3" && !h.q(k, "img") && h.q(k, ".set-one [role=alert]:not(.quiet)") && fold.hidden, [h.on(k), h.line(k)]);
      T.check(k + ": ...the keyboard is where it was", h.d.activeElement === h.seg(k, other), h.d.activeElement.outerHTML.slice(0, 90));
      h.posts.length = 0;
    }

    h.w.settingsShow("sec-memory"); await settle(h.w); h.w.settingsShow("sec-models"); await settle(h.w);
    T.check("a refusal that was seen is not there on the next visit", HOW.every(([k]) => !h.q(k, '[role="alert"]')), HOW.map(([k]) => h.line(k)));

    // the fold lives through a repaint, and is closed on the next visit
    const mods = { promptbudget: h.w.hermesPromptBudget, toolbudget: h.w.hermesToolBudget, context: h.w.hermesContext };
    for (const k of Object.keys(mods)) { await h.fold(k); mods[k].paint(); }
    const shut = () => HOW.map(([k]) => h.q(k, ".set-fold").hidden + h.q(k, ".set-chev").getAttribute("aria-expanded")).join();
    T.check("an open fold stays open when its card is drawn again", shut() === "falsetrue,falsetrue,falsetrue", shut());
    h.w.settingsShow("sec-memory"); await settle(h.w); h.w.settingsShow("sec-models"); await settle(h.w);
    T.check("...and is closed on the next visit", shut() === "truefalse,truefalse,truefalse", shut());
  });
  // Hermes never summarizes before 64,000 tokens (agent/model_metadata.py): in
  // a window that size the three choices are one, and the row says which
  await scenario("long conversations, a small window", async function () {
    const at = (window, threshold) => Object.assign(clone(CX), { window, values: Object.assign({}, CX.values, { threshold }) });
    const h = await open({ pb: PB3, cx: at(65536, 0.5) });
    T.check("65,536: no choice that changes nothing, and the row says when it happens", h.segs("context").length === 0 && h.line("context") === "Earlier messages are summarized at 64,000 tokens, the earliest Hermes allows with this window.", [h.segs("context").length, h.line("context")]);
    T.check("...its fields are still behind the chevron, with the same number", (await h.fold("context"), !h.q("context", ".set-fold").hidden) && text(h.q("context", '[data-pre="threshold"]')) === "Compacts at 64,000 tokens, the earliest Hermes allows with this window" &&
      text(h.q("context", '[data-pre="target_ratio"]')) === "About 12,800 tokens of summary", text(h.q("context", '[data-pre="threshold"]')));
    const m = await open({ pb: PB3, cx: at(100000, 0.5) });
    T.check("100,000: the choices differ, so they are there; the one in force is named in tokens", m.segs("context").length === 3 && m.on("context") === "50%" && /^Earlier messages are summarized at 64,000 tokens, the earliest/.test(m.line("context")), m.line("context"));
    const s = await open({ pb: PB3, cx: at(40000, 0.5) });
    T.check("a window under the minimum: 85% of it, whatever is chosen", s.segs("context").length === 0 && /^Earlier messages are summarized at 34,000 tokens/.test(s.line("context")), s.line("context"));
    const old = at(65536, 0.5); delete old.compact_rule;
    const o = await open({ pb: PB3, cx: old });
    T.check("a dashboard that does not send the rule yet: the part of the window, as before", o.segs("context").length === 3 && o.line("context") === "Earlier messages are summarized once the conversation is this full.", o.line("context"));
  });
  await scenario("rows, unapplied changes behind the chevron", async function () {
    const h = await open({ pb: PB3 }), leave = async () => { h.w.settingsShow("sec-memory"); await settle(h.w); h.w.settingsShow("sec-models"); await settle(h.w); };
    const tick = async (on) => { const el = h.q("promptbudget", 'input[data-ts="file"]'); el.checked = on; el.dispatchEvent(new h.w.Event("change", { bubbles: true })); await settle(h.w); };
    const said = (k) => / Changes not saved yet\.$/.test(h.line(k));
    T.check("nothing is said while there is nothing to save", !HOW.some(([k]) => said(k)), HOW.map(([k]) => h.line(k)));
    await h.fold("promptbudget"); await tick(false); await h.fold("context"); h.type(h.q("context", 'input[data-k="protect_last_n"]'), "35");
    T.check("a number typed is said in the row at once", said("context"), h.line("context"));
    await leave();
    T.check("ticks and numbers that wait for Apply are said in the closed rows", said("promptbudget") && said("context") && h.q("promptbudget", ".set-fold").hidden && h.q("context", ".set-fold").hidden, [h.line("promptbudget"), h.line("context")]);
    await h.fold("promptbudget"); await tick(true); h.type(h.q("context", 'input[data-k="protect_last_n"]'), "20");
    T.check("...and no longer once they are as saved", !said("promptbudget") && !said("context"), [h.line("promptbudget"), h.line("context")]);
  });
  await scenario("rows, half-made changes", async function () {
    const h = await open({ pb: PB3 });
    // a tick and a restart box in the fold are not the row's business
    await h.fold("promptbudget");
    const box = (s) => h.q("promptbudget", s), set = async (el, on) => { el.checked = on; el.dispatchEvent(new h.w.Event("change", { bubbles: true })); await settle(h.w); };
    await set(box('input[data-ts="file"]'), false); await set(box("input[data-restart]"), true);
    const lean = Object.assign(clone(PB3), { profile: "lean" }); lean.toolsets[1].enabled = false;
    let asked = 0; h.w.confirm = () => { asked++; return true; };
    h.now.post = { ok: true, changed: true, before: PB.current, after: PB.current, budget: lean };
    await h.pick("promptbudget", "lean");
    T.check("a pick never sends the ticks, nor a restart", JSON.stringify(h.posts) === '[["/api/prompt/budget",{"profile":"lean"}]]' && asked === 0, h.posts);
    T.check("...and says who gets it, and until when the others do not", h.line("promptbudget") === "Saved. New conversations use it; open ones keep their tools until the agent service restarts.", h.line("promptbudget"));
    const out = gate(); h.now.post = () => out.p;
    h.w.__click(h.seg("promptbudget", "full")); await settle(h.w);
    await set(box('input[data-ts="file"]'), false);
    out.open({ ok: true, changed: true, before: PB.current, after: PB.current, budget: PB3 }); await settle(h.w);
    T.check("a tick changed while a save was out is kept", !box('input[data-ts="file"]').checked && !box('button[data-act="apply"]').disabled && h.on("promptbudget") === "Full", h.on("promptbudget"));

    // a number half typed in the fold is never written by the row
    const f = (k) => h.q("context", 'input[data-k="' + k + '"]'); h.posts.length = 0;
    await h.fold("context"); h.type(f("protect_last_n"), "3"); h.type(f("threshold"), "0.9");
    const saved = Object.assign(clone(CX), { values: Object.assign({}, CX.values, { threshold: 0.8 }) });
    h.now.post = { ok: true, changed: true, before: CX.values, after: saved.values, compression: saved };
    await h.pick("context", 0.8);
    T.check("Long conversations: the row sends its number and no field of the fold", JSON.stringify(h.posts) === '[["/api/context/compression",{"threshold":0.8}]]', h.posts);
    T.check("...the half-typed one is still there, and \"Compact at\" is what was picked", f("protect_last_n").value === "3" && f("threshold").value === "0.8" && h.on("context") === "80%", [f("protect_last_n").value, f("threshold").value]);
    T.check("...and the row says who gets it, and that the rest is not saved", h.line("context") === "Saved. New conversations use it; open ones keep what they started with. Other changes are not saved yet.", h.line("context"));
    h.now.post = BOOM; h.type(f("threshold"), "0.9"); await h.pick("context", 0.5);
    T.check("refused: what was typed stays", f("threshold").value === "0.9" && f("protect_last_n").value === "3" && h.on("context") === "80%", [f("threshold").value, h.on("context")]);
    h.type(f("threshold"), "0.7");
    T.check("...and the reason goes with the next key, from the row too", h.line("context") === "Earlier messages are summarized once the conversation is this full. Changes not saved yet.", h.line("context"));
    h.w.settingsShow("sec-memory"); await settle(h.w); h.w.settingsShow("sec-models"); await settle(h.w);
    T.check("...on the next visit it is still there, behind a closed chevron", f("protect_last_n").value === "3" && h.q("context", ".set-fold").hidden);
  });
  await scenario("rows, values that are none of the choices", async function () {
    const own = Object.assign(clone(PB3), { profile: "custom" }), cx = clone(CX), tb = clone(TB); own.toolsets[0].enabled = false; own.current.tool_count = 14;
    cx.values.threshold = 0.7; tb.settings.max_chars = 16000;
    const h = await open({ pb: own, cx, tb });
    T.check("tools: none is chosen, the row says it is the owner's own, and Tab still reaches the choices", h.on("promptbudget") === "" && /^Your own selection, 14 tools\./.test(h.line("promptbudget")) && h.segs("promptbudget").map((b) => b.tabIndex).join() === "0,-1,-1", h.line("promptbudget"));
    T.check("conversations: 70% is a choice of its own, in order, and the chosen one", h.segs("context").map((b) => b.textContent).join() === "50%,65%,70%,80%" && h.on("context") === "70%", h.segs("context").map((b) => b.textContent));
    T.check("results: so is 16k", h.segs("toolbudget").map((b) => b.textContent).join() === "12k,16k,24k" && h.on("toolbudget") === "16k", h.segs("toolbudget").map((b) => b.textContent));
    const off = clone(CX); off.enabled = false; off.limits.threshold = { min: 0.6, max: 0.9 };
    const g = await open({ cx: off });
    T.check("summarizing switched off in the config is said in the row", g.line("context") === "Switched off in your Hermes config, so nothing is summarized.", g.line("context"));
    T.check("a choice the server would refuse is not offered; the saved one always is", g.segs("context").map((b) => b.textContent).join() === "50%,65%,80%" && g.on("context") === "50%");
    // a later read that fails keeps what an earlier one brought, and says so
    g.now.cx = g.now.pb = g.now.tb = DEAD;
    for (const m of [g.w.hermesContext, g.w.hermesPromptBudget, g.w.hermesToolBudget]) m.state.loaded = false;
    await g.w.mindExtras(); await settle(g.w);
    T.check("a read that failed later is in the row, with Retry, over the last good choices", HOW.every(([k]) => /^Could not load this setting: the dashboard did not answer/.test(g.line(k)) && !!g.q(k, '.set-one [data-act="retry"]') && g.segs(k).length > 1), HOW.map(([k]) => g.line(k)));
    T.check("...as an alert in the muted words the page's other failed reads have; the red ones are for a save that was refused", HOW.every(([k]) => { const e = g.q(k, ".set-row-err"); return e.classList.contains("quiet") && e.getAttribute("role") === "alert"; }), HOW.map(([k]) => g.q(k, ".set-row-err").className));
  });

  // ---- models-14, 28, double clicks, Saved: Dictation -----------------------
  await scenario("dictation", async function () {
    const h = await open(), D = "dictation";
    h.w.settingsShow("sec-dictation"); await settle(h.w);
    const seg = (v) => h.q(D, 'button[data-seg="' + v + '"]'), folds = () => h.all(D, ".set-fold").map((f) => f.hidden);
    T.check("it has a page of its own, and says first whether it runs", h.card(D).closest(".set-panel").id === "sec-dictation" && text(h.q(D, "h2")) === "Dictation: Running", text(h.q(D, "h2")));
    T.check("every fold starts closed", !h.q(D, "details.dcadv").open && h.all(D, ".set-chev[aria-controls]").length === 3 && h.all(D, ".set-chev[aria-controls]").every((c) => c.getAttribute("aria-expanded") === "false" && h.d.getElementById(c.getAttribute("aria-controls")).hidden), folds());
    // on screen: no fold, closed, stands between it and the owner
    const seen = (el) => !!el && !(el.closest(".set-fold") || {}).hidden && !(el.closest("details:not([open])") && !el.closest("summary"));
    const can = Array.from(h.card(D).querySelectorAll("button,input,select,summary")).filter(seen).length;
    T.check("...and what is left to press is the three ways, the switch and four folds", can === 8, can);
    const line = (name) => h.all(D, ".set-row-label").find((x) => x.textContent === name).closest(".set-one");
    T.check("what happens to the sound and the one download are said without opening anything", /the audio never leaves it and no recording is kept\. On macOS 26, macOS downloads Apple's speech model once per language\./.test(text(line("Privacy and permissions"))));
    T.check("...and at the switch: off by default, where the words stay while it is on, that the counts are kept either way", /Off by default\. When on, the words stay on this Mac.*; the counts below are kept either way\./.test(text(line("Keep what was dictated"))) && line("Keep what was dictated").contains(h.q(D, "[data-keep]")));
    T.check("the chosen way is marked, and is the group's one Tab stop", h.all(D, "button[data-seg]").map((b) => b.getAttribute("aria-checked") + b.tabIndex).join() === "false-1,true0,false-1" &&
      css(h.w, seg("rules"), "background") === "var(--chip)" && css(h.w, seg("off"), "background") === "none", h.all(D, "button[data-seg]").map((b) => b.outerHTML));
    const key = (el, k, more) => el.dispatchEvent(new h.w.KeyboardEvent("keydown", Object.assign({ key: k, bubbles: true, cancelable: true }, more)));
    seg("rules").focus(); key(seg("rules"), "ArrowRight"); await settle(h.w);
    T.check("an arrow moves the focus and saves nothing", h.d.activeElement === seg("model") && h.posts.length === 0 && seg("rules").getAttribute("aria-checked") === "true");
    key(seg("model"), "Enter", { repeat: true }); await settle(h.w);
    T.check("...and a key that is held picks nothing", h.posts.length === 0, h.posts);
    const c = () => h.q(D, '[data-fold="clean"]');
    h.w.__click(c()); await settle(h.w);
    T.check("the chevron opens the three ways in words", !h.d.getElementById("dictation-clean").hidden && c().getAttribute("aria-expanded") === "true" && /Never wakes one, and falls back to the rules\./.test(text(h.d.getElementById("dictation-clean"))));
    h.w.hermesDictation.paint(); await settle(h.w);
    T.check("...and it stays open when the card is drawn again", !h.d.getElementById("dictation-clean").hidden);
    h.q(D, "details.dcadv").open = true; h.q(D, "details.dcadv").dispatchEvent(new h.w.Event("toggle"));
    h.w.settingsShow("sec-models"); await settle(h.w); h.w.settingsShow("sec-dictation"); await settle(h.w);
    T.check("the next visit starts with every fold closed", h.d.getElementById("dictation-clean").hidden && !h.q(D, "details.dcadv").open);
    const li = h.q(D, "ul.dcrecent li");
    const dates = h.all(D, ".dcwhen").map((x) => x.textContent), wide = Math.max(...dates.map((x) => x.length));
    T.check("the word count never breaks", css(h.w, li.querySelector(".dcmeta"), "white-space") === "nowrap" && text(li.querySelector(".dcmeta")) === "20 words · rules", text(li));
    T.check("what was said is whole and may wrap", text(li.querySelector(".dctext")) === SAID.replace(/\s+/g, " ") && css(h.w, li.querySelector(".dctext"), "white-space") !== "nowrap" && css(h.w, li.querySelector(".dctext"), "overflow") !== "hidden");
    T.check("...under the app, not beside it", css(h.w, li.querySelector(".dctext"), "grid-column") === "2/-1", css(h.w, li.querySelector(".dctext"), "grid-column"));
    T.check("the date column is the longest date, no wider", h.q(D, "ul.dcrecent").getAttribute("style") === "--dw:" + wide + "ch" && css(h.w, li.querySelector(".dcwhen"), "min-width") === "var(--dw,8ch)" && css(h.w, li.querySelector(".dcwhen"), "white-space") === "nowrap", h.q(D, "ul.dcrecent").getAttribute("style"));

    const n = () => h.all(D, '[data-dict="from"]').length;
    h.q(D, "details.dcadv").open = true; h.q(D, "details.dcadv").dispatchEvent(new h.w.Event("toggle"));
    h.w.__click(h.q(D, 'button[data-drop="dict"]'), { detail: 1 }); h.w.__click(h.q(D, 'button[data-drop="dict"]'), { detail: 2 });
    T.check("a double-click on Remove takes one row", n() === 2, n());
    const had = n();
    h.w.__click(h.q(D, 'button[data-add="dict"]'), { detail: 1 }); h.w.__click(h.q(D, 'button[data-add="dict"]'), { detail: 2 });
    T.check("a double-click on Add adds one row", n() === had + 1, [had, n()]);

    const held = gate(); h.now.post = () => held.p;
    h.type(h.all(D, '[data-dict="from"]')[2], "adn"); h.type(h.all(D, '[data-dict="to"]')[2], "and");
    h.w.__click(h.q(D, 'button[data-act="save"]')); await settle(h.w);
    h.type(h.all(D, '[data-dict="to"]')[0], "typed later");
    const stored = clone(DC); stored.settings.dictionary = { hermez: "Hermes", wen: "when", adn: "and" }; h.now.dc = stored;
    held.open({ ok: true }); await settle(h.w);
    T.check("a rule edited while the save was out is kept, and can be saved", h.all(D, '[data-dict="to"]')[0].value === "typed later" && !h.q(D, 'button[data-act="save"]').disabled, h.all(D, '[data-dict="to"]').map((x) => x.value));

    h.now.post = { ok: true };
    h.w.__click(seg("off")); await settle(h.w);
    const ok = h.all(D, ".dcok");
    T.check("Saved is said once, beside the cleanup it was for", ok.length === 1 && /^Saved \d/.test(text(ok[0])) && ok[0].getAttribute("role") === "status" && ok[0].closest(".set-one").contains(seg("off")), ok.map((x) => x.outerHTML));
    h.now.post = BOOM;
    h.w.__click(seg("model")); await settle(h.w);
    T.check("a server error reads as one, and no Saved beside it", text(h.q(D, '[role="alert"]')) === "Not saved: the dashboard hit an error" && h.q(D, '[role="alert"]').closest(".set-one").contains(seg("model")) && !h.q(D, ".dcok"), text(h.q(D, '[role="alert"]')));

    const bare = clone(DC); bare.running = false; bare.install = { built: false, build_cmd: "bash app/build-dictation.sh", launch_note: "Launch it yourself (double-click)." };
    const b = await open({ dc: bare }), note = text(b.card(D));
    const no = clone(DC); no.status = { mic: "granted", accessibility: "denied", speech: "granted", note: "Accessibility is off" };
    const den = await open({ dc: no });
    // running, but without a permission it needs: "hold the key and talk" would
    // be a promise it cannot keep
    const state = async (over) => { const x = clone(DC); x.status = Object.assign({ mic: "granted", accessibility: "granted", speech: "granted" }, over); const p = await open({ dc: x }); return [text(p.q(D, ".set-one")), p.q(D, ".dcdot.is-warn")]; };
    const [okLine] = await state({}), [micLine, micDot] = await state({ mic: "denied" }), [twoLine] = await state({ mic: "denied", accessibility: "unknown" }), [noneLine] = await state({ mic: "unknown", accessibility: undefined });
    T.check("all granted: hold the key and talk", /and talk; let go/.test(okLine) && !/System Settings/.test(okLine), okLine);
    T.check("the microphone denied: that it cannot take dictation, and where to allow it, without opening anything", /It cannot take dictation: allow Microphone in System Settings › Privacy & Security\./.test(micLine) && !/and talk; let go/.test(micLine) && !!micDot, micLine);
    T.check("...and every permission that is missing (the helper says \"unknown\" for Accessibility that is off)", /allow Microphone and Accessibility in System Settings/.test(twoLine), twoLine);
    T.check("...but not one that was never asked for or never reported", /and talk; let go/.test(noneLine), noneLine);
    T.check("a permission that was denied, and the helper's own words, are in sight", den.q(D, ".dcperms") && !den.q(D, ".dcperms").closest(".set-fold") && den.all(D, ".dcperms").length === 1 && /Accessibility is off/.test(text(den.q(D, ".set-one"))), text(den.card(D)).slice(0, 300));
    T.check("not built: the launch is asked for once", (note.match(/launch it yourself/gi) || []).length === 1 && /Then run open /.test(note), note.slice(0, 500));
  });
  // the rules are on their way when another setting is saved and read back
  await scenario("dictation, two saves", async function () {
    const D = "dictation", h = await open(), to = (i) => h.all(D, '[data-dict="to"]')[i], btn = () => h.q(D, 'button[data-act="save"]');
    const send = async (answer) => { const out = gate(); h.now.post = (u, b) => ("dictionary" in b ? out.p : { ok: true }); h.w.__click(btn()); await settle(h.w); return () => { out.open(answer); return settle(h.w); }; };
    const way = async (v) => { h.w.__click(h.q(D, 'button[data-seg="' + v + '"]')); await settle(h.w); };
    h.w.settingsShow("sec-dictation"); await settle(h.w);
    h.q(D, "details.dcadv").open = true; h.q(D, "details.dcadv").dispatchEvent(new h.w.Event("toggle"));
    h.type(to(0), "changed");
    T.check("changes not saved yet are said on the line itself", /3 replacements, changes not saved yet$/.test(text(Array.from(h.q(D, "details.dcadv summary").querySelectorAll(".set-row-sub"))[0])) && !h.q(D, "[data-unsaved]").hidden, text(h.q(D, "summary")));
    let answer = await send(BOOM);
    await way("off");
    T.check("rules on their way stay in the editor when another setting is saved", to(0).value === "changed", to(0).value);
    T.check("...and the button still says so", text(btn()) === "Saving…" && btn().disabled, text(btn()));
    h.type(to(1), "later");
    T.check("...so a row typed now cannot start a second save beside it", btn().disabled);
    await answer();
    T.check("refused: every row is as typed and can be sent again", to(0).value === "changed" && to(1).value === "later" && !btn().disabled && text(btn()) === "Save changes", [to(0).value, to(1).value]);
    T.check("...with the reason beside the button", text(h.q(D, "details.dcadv .dcerr")) === "Not saved: the dashboard hit an error", text(h.q(D, ".dcerr")));
    const stored = clone(DC); stored.settings.dictionary = { hermez: "changed", teh: "later", wen: "WHEN" };
    answer = await send({ ok: true });
    await way("rules"); h.now.dc = stored; await answer();
    T.check("saved: the editor shows what was stored", to(0).value === "changed" && to(2).value === "WHEN" && btn().disabled && /^Saved /.test(text(h.q(D, "details.dcadv .dcok"))), h.all(D, '[data-dict="to"]').map((x) => x.value));
  });
  await scenario("dictation, server", async function () {
    const py = "import ast,sys\nt=ast.parse(open(sys.argv[1],encoding='utf-8').read())\nf=[n for n in t.body if isinstance(n,ast.FunctionDef) and n.name=='_dct_recent']\n" +
      "ns={}\nexec(compile(ast.Module(f,[]),'x','exec'),ns)\nr=ns['_dct_recent']([{'ts':1,'text':'w'*1500}],True)\nprint(len(r[0]['text']), 'text' in ns['_dct_recent']([{'ts':1,'text':'w'}],False)[0])";
    const r = cp.spawnSync("python3", ["-c", py, path.join(REPO, "dashboard", "aux_dictation.py")], { encoding: "utf8", timeout: 60000 });
    T.check("the server sends the kept text whole, and none when it is not kept", String(r.stdout).trim() === "1500 False", String(r.stdout) + String(r.stderr).slice(-300));
  });

  // ---- models-12, 24 and the failure words: all four ------------------------
  await scenario("shared", async function () {
    const h = await open();
    for (const [k, foot] of [["promptbudget", ".pbfoot"], ["toolbudget", ".tbfoot"], ["toolbudget", ".tbsave"]]) {
      const el = h.q(k, foot), inner = el && el.firstElementChild;
      T.check(k + " " + foot + ": the line spans the card, the words keep 72ch", css(h.w, el, "border-top") === "1px solid var(--hairline)" && css(h.w, el, "max-width") === "(unset)" && css(h.w, inner, "max-width") === "72ch",
        [css(h.w, el, "max-width"), css(h.w, inner, "max-width")]);
    }
    // Dictation's stands under the permission lines, which end on a line of their own
    { const el = h.q("dictation", ".dcfoot"); T.check("dictation .dcfoot: the words keep 72ch, and no second line right under the permissions' own",
      css(h.w, el, "max-width") === "(unset)" && css(h.w, el.firstElementChild, "max-width") === "72ch" && !/1px/.test(css(h.w, el, "border-top")) && /1px solid/.test(css(h.w, h.q("dictation", ".dcperm"), "border-bottom")),
      [css(h.w, el, "border-top"), css(h.w, el.firstElementChild, "max-width")]); }
    for (const k of ["promptbudget", "toolbudget", "context"]) {
      const on = h.segs(k).find((b) => b.getAttribute("aria-checked") === "true"), no = h.segs(k).find((b) => b.getAttribute("aria-checked") !== "true");
      T.check(k + ": the chosen option stands out by fill, ink and an edge, not by an accent", css(h.w, on, "background") === "var(--chip)" && css(h.w, on, "color") === "var(--ink)" && /inset/.test(css(h.w, on, "box-shadow")) && css(h.w, no, "background") === "none" && css(h.w, no, "color") === "var(--muted)", [css(h.w, on, "background"), css(h.w, no, "background")]);
    }
    const f = await open({ pb: DEAD, tb: DEAD, cx: DEAD, dc: DEAD });
    for (const [k, noun] of [["promptbudget", "this setting"], ["toolbudget", "this setting"], ["context", "this setting"], ["dictation", "the dictation settings"]])
      T.check(k + ": a failed read is \"Could not load\" and Retry", new RegExp("Could not load " + noun + ": the dashboard did not answer").test(text(f.card(k))) && !!f.q(k, 'button[data-act="retry"]'), text(f.card(k)).slice(-160));
    T.check("no page error in any of this", h.w.__errors.length === 0 && f.w.__errors.length === 0, h.w.__errors.concat(f.w.__errors).map(String).slice(0, 3));
  });
  T.done();
})();
