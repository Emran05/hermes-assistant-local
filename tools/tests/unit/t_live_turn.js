// t_live_turn.js — the live turn in the conversation (index.html: STEP_SAY,
// stepLine, turnSum, turnFold, nowLine, turnLive), on the REAL page in the mini
// DOM (_a11y_dom.js); no dashboard, no model.
//   * every tool Hermes has is one state of the figure and one plain sentence,
//     and a tool nobody here knows (MCP) is said in the server's words
//   * a step that is over is over, never a success: no result is made up, and
//     failed, not allowed and "not known how it ended" are said
//   * one live line: figure, what, on what, seconds; nothing flashes by; the
//     approval and the reply never wait
//   * one line when the reply is there, the same after a reload, that opens
//   * search hits light up only for results that came
//   * VoiceOver hears each step once and no seconds
//   * text and addresses from the outside stay text, and links only http(s)
// The look, the timing on a real clock and the scroll are browser/t_live_turn_real.js.
"use strict";
const fs = require("fs");
const path = require("path");
const { bootDashboard, harness, computedValue } = require("./_a11y_dom.js");
const T = harness();
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");

const STATES = ["idle", "starting", "thinking", "searching", "reading", "running", "files", "editing", "screen", "memory", "skill", "delegating", "claude", "writing", "waiting", "done", "stopped", "failed"];
const step = (o) => Object.assign({ id: "s1", tool: "terminal", kind: "running", label: "Running a command", detail: "npm test", at: 1, ms: 1200, state: "ended" }, o);
const search = (o) => step(Object.assign({ tool: "web_search", kind: "searching", label: "Searching the web", detail: "zebra finches" }, o));
const live = (o) => Object.assign({}, o, { ms: null, state: "running" });
const HOSTILE = '"><img src=x onerror=alert(1)><script>x</script>';

const answered = (c) => c.w.__fetches.filter((x) => /\/api\/chat\/approve/.test(x.url)).length;

async function boot(o) {
  o = o || {};
  const figs = [], st = { poll: {}, now: 1e6 };
  const w = await bootDashboard({ aux: o.aux || [], routes: Object.assign({
    "/api/chat/poll": () => (st.poll === "down" ? null : Object.assign({ ok: true, state: "running", text: "", status: "", approval: null, done: false, reply: "", deep: null, submitted: true, steps: [], coming: null, elapsed: 0 }, st.poll)),
    "/api/chat/approve": { ok: true }, "/api/history": () => st.history || { messages: [] }
  }, o.routes || {}), before: (w) => {
    delete w.toast;
    w.HermesFigure = { create(el, opt) {
      const f = { el, size: opt.size, states: [opt.state], hits: [], rates: [], gone: 0, still() {}, set(s) { f.states.push(s); }, hit(n) { f.hits.push(n); }, rate(n) { f.rates.push(n); }, destroy() { f.gone++; } };
      figs.push(f); return f; } };
    if (o.before) o.before(w);
  } });
  w.performance.now = () => st.now;
  await w.__tick(); w.__run("setView('agent')"); await w.__tick();
  const d = w.document, m = d.getElementById("msgs");
  const c = { w, d, m, st, figs,
    line: () => m.querySelector(".turn-now"),
    say: () => { const l = c.line(); return l ? [l.querySelector(".tn-l").textContent, l.querySelector(".tn-s").textContent, l.querySelector(".tn-on").textContent] : null; },
    rows: () => [...m.querySelectorAll(".ts")].filter((r) => !r.hidden && !r.closest("[hidden]")).map((r) => [r.querySelector(".ts-a").textContent, (r.querySelector(".ts-r") || { textContent: "" }).textContent].join(" | ")),
    sum: () => { const b = m.querySelector(".turn-sum"); return b && !b.hidden ? b.textContent : null; },
    heard: () => (d.getElementById("turn-live") || { textContent: "" }).textContent,
    fig: () => figs.filter((f) => !f.gone),
    // ms of page time: the 250 ms clock of the line, and no poll
    wait: async (ms) => { for (let t = 0; t < ms; t += 250) { st.now += Math.min(250, ms - t); w.__intervals.filter((i) => i.ms === 250).forEach((i) => i.fn()); } await w.__tick(); },
    // the next poll, 700 ms after the last one was asked for
    poll: async (p, ms) => { st.poll = p; await c.wait(ms === undefined ? 700 : ms);
      const due = w.__timers.filter((t) => t.ms === 700 || t.ms === 1500); due.forEach((t) => w.__timers.splice(w.__timers.indexOf(t), 1)); due.forEach((t) => t.fn.apply(null, t.args)); await w.__tick(); },
    // the card has been painted: Approve counts its half second from there
    painted: async () => { for (let n = 0; n < 2; n++) { const due = w.__timers.filter((t) => t.ms === 16); due.forEach((t) => w.__timers.splice(w.__timers.indexOf(t), 1)); due.forEach((t) => t.fn.apply(null, t.args)); } await w.__tick(); },
    start: async (p) => { st.poll = p; w.__run("session='chat-a'"); c.turn = w.__run("streamJob('J1',null,'chat-a')"); await w.__tick(); }
  };
  return c;
}
async function scenario(name, fn) {
  console.log(name);
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}

(async function main() {
  const c0 = await boot(), f = (n) => c0.w.__run(n);
  const row = (s) => { const e = c0.d.createElement("div"); e.innerHTML = f("stepHTML")(s); return e.firstElementChild; };
  const said = (s) => { const r = row(s); return [r.querySelector(".ts-a").textContent, r.querySelector(".ts-r").textContent].join(" | "); };

  await scenario("every tool has one state and one sentence", async function () {
    // the server's table (hermes_rpc._STEP_TOOLS) is the list that must be covered
    const py = fs.readFileSync(path.join(REPO, "dashboard", "hermes_rpc.py"), "utf8");
    const table = /_STEP_TOOLS = \{([\s\S]*?)\n\}/.exec(py)[1], known = [...table.matchAll(/^\s+"(\w+)": \("(\w+)", "([^"]+)"\)/gm)].map((m) => ({ tool: m[1], kind: m[2], label: m[3] }));
    T.check("(setup) the server's table was read", known.length > 35, known.length);
    const SAY = f("STEP_SAY"), say = f("stepSay"), own = Object.keys(SAY);
    T.check("every tool of the server's table is in the page's", known.every((k) => own.includes(k.tool)), known.filter((k) => !own.includes(k.tool)).map((k) => k.tool));
    // the other tools Hermes 0.18 registers
    const more = "ha_list_entities ha_get_state ha_list_services ha_call_service kanban_show kanban_list kanban_complete kanban_block kanban_heartbeat kanban_comment kanban_create kanban_link kanban_unblock project_create project_list project_switch discord discord_admin feishu_doc_read feishu_drive_add_comment feishu_drive_list_comment_replies feishu_drive_list_comments feishu_drive_reply_comment yb_query_group_info yb_query_group_members yb_search_sticker yb_send_dm yb_send_sticker xai_video_edit xai_video_extend".split(" ");
    T.check("...and so are the plugins' tools", more.every((k) => own.includes(k)), more.filter((k) => !own.includes(k)));
    const bad = own.filter((k) => { const y = say({ tool: k, kind: "other", label: "x" });
      return !STATES.includes(y.fig) || !f("TURN_ICONS")[y.ic] || [y.ing, y.did, y.todo].some((t) => !t || /[_|]/.test(t)) || !/^[A-Z]/.test(y.ing + "") || !/^[A-Z]/.test(y.did) || !/^[a-z]/.test(y.todo) || !/ing\b/.test(y.ing) || y.ing === y.did; });
    T.check("each has a state the figure draws, an icon, and a sentence for before, during and after", !bad.length, bad);
    T.check("where the server has a kind, the figure is that kind", known.filter((k) => k.kind !== "other").every((k) => say(k).fig === k.kind), known.filter((k) => k.kind !== "other" && say(k).fig !== k.kind));
    T.check("words, not names: Running a command, Reading a page, Searching the web", ["terminal", "web_extract", "web_search"].map((t) => f("stepDoing")(say({ tool: t }))).join() === "Running a command,Reading a page,Searching the web");
    const mcp = say({ tool: "mcp__github__list_issues", kind: "other", label: "Using github list issues" });
    T.check("an MCP tool is said in the server's words, in each tense", mcp.fig === "running" && mcp.ing === "Using github list issues" && mcp.did === "Used github list issues" && mcp.todo === "use github list issues", mcp);
    T.check("...and so is a new one, with a kind the page does not know", said({ id: "x", tool: "teleport", kind: "warp", label: "Using teleport", detail: "home", at: 0, ms: 50, state: "ended" }) === "Used teleport: home | <0.1s", said({ tool: "teleport", kind: "warp", label: "Using teleport", detail: "home", ms: 50, state: "ended" }));
    T.check("a tool called like something every object has is only a name", say({ tool: "constructor", label: "Using constructor" }).did === "Used constructor" && say({ tool: "__proto__", label: "" }).ing === "Using a tool");
    T.check("a command that asks Claude is asking Claude", (() => { const y = say({ tool: "terminal", kind: "claude", label: "Asking Claude" }); return y.fig === "claude" && y.did === "Asked Claude"; })());
  });

  await scenario("a step that is over", async function () {
    const words = {
      "Searched the web for zebra finches | 8 results1.2s": search({ count: 8 }), "Searched the web for zebra finches | 1 result1.2s": search({ count: 1 }),
      "Searched the web for zebra finches | no results1.2s": search({ count: 0 }), "Searched the web for zebra finches | 1.2s": search(),
      "Ran npm test | exit 01.2s": step({ exit: 0 }), "Ran npm test | exit 11.2s": step({ exit: 1 }), "Ran npm test | 1.2s": step(),
      "Tried to run npm test | failed, exit 21.2s": step({ state: "failed", exit: 2 }), "Tried to run npm test | failed1.2s": step({ state: "failed" }),
      "Did not run npm test | not allowed": step({ state: "blocked", ms: 5700 }), "Tried to run npm test | not known how it ended": step({ unknown: true, ms: null }),
      "Searched files for TODO | 14 matches1.2s": step({ tool: "search_files", detail: "TODO", count: 14 }), "Searched files for TODO | no matches1.2s": step({ tool: "search_files", detail: "TODO", count: 0 }),
      "Tried to read example.org/a | failed1.2s": step({ tool: "web_extract", detail: "https://www.example.org/a/", state: "failed", count: 0 }),
      "Opened example.org/a | nothing read1.2s": step({ tool: "web_extract", detail: "https://www.example.org/a/", count: 0 }),
      "Clicked on the screen | 1.2s": step({ tool: "computer_use", detail: "click" }), "Tried to use the screen: click | failed1.2s": step({ tool: "computer_use", detail: "click", state: "failed" }),
      "Updated memory | 1.2s": step({ tool: "memory", detail: "user" }), "Gave a task to a helper: Check it | 1.2s": step({ tool: "delegate_task", detail: "Check it" }),
      "Read the skill long-report | 1.2s": step({ tool: "skill_view", detail: "long-report" }), "Read a file | 1.2s": step({ tool: "read_file", detail: "" })
    };
    for (const k of Object.keys(words)) T.check("“" + k.replace(/(\D)(\d+\.\ds)$/, "$1 · $2") + "”", said(words[k]) === k, said(words[k]));
    const all = Object.values(words).map((s) => row(s));
    T.check("no row claims a success: no tick, no 'done', no 'ok', no green", all.every((r) => !/done|\bok\b|✓|success/i.test(r.textContent) && !/ok-ink|--good|\bok\b/.test(r.innerHTML)));
    T.check("only a failed one is in the colour of an error", all.every((r) => !!r.querySelector(".bad") === (r.getAttribute("data-state") === "failed")));
    T.check("lists have no figure, only a line icon", all.every((r) => r.querySelectorAll("svg.ic").length === 1 && !r.querySelector("canvas,.fig")));
  });

  await scenario("sources", async function () {
    const S = [{ host: "www.a.org", title: "A", url: "https://www.a.org/x" }, { host: "www.a.org", title: "", url: "https://www.a.org/docs/two/" }, { host: "b.org", title: HOSTILE, url: "https://b.org/" },
      { host: "evil", title: "no", url: "javascript:alert(1)" }, { host: "evil", title: "no", url: "file:///etc/passwd" }];
    const r = row(search({ count: 9, sources: S })), as = [...r.querySelectorAll(".ts-src a")];
    T.check("each is a link named by its host, a second page of one host by its path too", as.map((a) => a.textContent).join() === "a.org,a.org/docs/two,b.org", as.map((a) => a.textContent));
    T.check("only http(s) addresses are links", as.length === 3 && !/javascript:|file:/.test(r.innerHTML), r.innerHTML);
    const got = []; c0.w.open = (u, t, o) => got.push([u, t, o]);
    const fold = f("turnFold")([search({ sources: S })]); c0.m.appendChild(fold);
    [...fold.querySelectorAll("a")].forEach((a) => a.click());
    T.check("a click opens it outside, through the page's own link rule", got.length === 3 && got[0][0] === "https://www.a.org/x" && got.every((g) => g[1] === "_blank" && /noopener/.test(g[2])), got);
    fold.remove();
    const one = row(step({ tool: "web_extract", kind: "reading", detail: "https://www.a.org/x", count: 1, sources: [S[0]] }));
    T.check("one page read: its title is the link, with its host", one.querySelector(".ts-a").textContent === "Read A a.org" && one.querySelectorAll("a").length === 1 && !one.querySelector(".ts-src"), one.innerHTML);
    T.check("three pages: what was read, and a link for each it gave", (() => { const p = row(step({ tool: "web_extract", detail: "https://a.org", count: 3, sources: [S[0], S[2]] })); return /^Read 3 pages/.test(p.textContent) && p.querySelectorAll(".ts-src a").length === 2; })());
    const un = (o) => said(step(Object.assign({ tool: "web_extract", kind: "reading", detail: "https://a.org" }, o)));
    T.check("no count in the result: pages were opened, and no number of read ones is made up",
      un({ sources: [S[0], S[1], S[2]] }) === "Opened a.org and 2 more | 1.2s" && un({ sources: [S[0]] }) === "Opened A a.org | 1.2s" && un({}) === "Opened a.org | 1.2s", [un({ sources: [S[0], S[1], S[2]] }), un({ sources: [S[0]] }), un({})]);
    T.check("...nor in the line of the turn", f("turnSum")([step({ tool: "web_extract", sources: [S[0], S[1], S[2]] })]) === "Opened 3 pages", f("turnSum")([step({ tool: "web_extract", sources: [S[0], S[1], S[2]] })]));
    const six = Array.from({ length: 6 }, (x, i) => ({ host: "h" + i + ".org", title: "", url: "https://h" + i + ".org/" })), box = c0.d.createElement("div");
    const shown = (cls) => { box.className = cls; box.innerHTML = f("stepHTML")(search({ sources: six })); c0.m.appendChild(box);
      const v = [...box.querySelectorAll(".ts-src>*")].filter((e) => (computedValue(c0.w, e, "display") || {}).value !== "none").map((e) => e.textContent); box.remove(); return v.join(); };
    T.check("six sources: how many there are after the third stands there only while it runs (which three: browser/t_live_turn_real.js)", shown("turn live").endsWith("h5.org,+3") && shown("turn") === six.map((x) => x.host).join(), [shown("turn live"), shown("turn")]);
    const evil = [search({ detail: HOSTILE, sources: [S[2]] }), step({ detail: HOSTILE }), step({ tool: HOSTILE, label: "Using " + HOSTILE, kind: HOSTILE, detail: HOSTILE, state: HOSTILE }), step({ tool: "web_extract", count: 1, sources: [S[2]] })].map(row);
    T.check("text from outside stays text: in a detail, a title, a name, a state", evil.every((e) => !e.querySelector("img,script") && e.tagName === "LI"), evil.map((e) => e.outerHTML));
  });

  await scenario("the one line of a turn", async function () {
    const sum = f("turnSum"), span = f("turnSpan"), many = (n, o) => Array.from({ length: n }, (x, i) => (typeof o === "function" ? o(i) : o));
    const web = many(3, search({ count: 8 })).concat(step({ tool: "web_extract", count: 2 }));
    T.check("Searched the web 3 times, read 2 pages", sum(web) === "Searched the web 3 times, read 2 pages", sum(web));
    T.check("twice, once: words", sum([search(), search()]) === "Searched the web twice" && sum([search()]) === "Searched the web");
    const mix = [step({ exit: 0 }), step({ tool: "patch", detail: "a" }), step({ tool: "write_file", detail: "a" }), step({ tool: "patch", detail: "b" }), step({ tool: "read_file", detail: "c" })];
    T.check("a file edited twice is one file", sum(mix) === "Ran 1 command, edited 2 files, read 1 file", sum(mix));
    const bad = [step({ tool: "web_extract", state: "failed", count: 0 }), step({ state: "failed", exit: 2 }), step({ state: "blocked" }), step({ tool: "patch", state: "failed" }), step({ tool: "execute_code", unknown: true, ms: null })];
    T.check("what failed is not claimed: no page read, no file edited; failed, not allowed and unknown are counted",
      sum(bad) === "Ran 1 command, ran code, 3 steps failed, 1 step not allowed, 1 step with no known result", sum(bad));
    T.check("a visit without a count is not 'read 1 page'", sum([step({ tool: "web_extract" }), step({ tool: "browser_navigate" }), step({ tool: "browser_click" })]) === "Opened 2 pages", sum([step({ tool: "web_extract" }), step({ tool: "browser_navigate" }), step({ tool: "browser_click" })]));
    T.check("only things that failed", sum([step({ tool: "patch", state: "failed" })]) === "1 step failed" && sum([step({ state: "blocked" })]) === "1 step not allowed");
    T.check("older steps the server no longer has", sum([step()], 12) === "Ran 1 command and 12 more", sum([step()], 12));
    const kinds = ["web_search", "web_extract", "terminal", "patch", "read_file", "memory", "todo", "skill_view"].map((t) => step({ tool: t, detail: t, count: t === "web_extract" ? 1 : undefined }));
    T.check("many kinds: the four that say most, and a number for the rest", sum(kinds) === "Searched the web, read 1 page, ran 1 command, edited 1 file, 4 other steps", sum(kinds));
    T.check("the time is from the first start to the last end, not a sum", span([step({ at: 2, ms: 3000 }), step({ at: 2.5, ms: 1000 }), step({ at: 9, ms: 4000 })]) === 11);
    T.check("...and not said when a step's end is not known", span([step(), step({ ms: null, unknown: true })]) === 0);
    const el = f("turnFold")([step({ at: 1, ms: 74200, exit: 0 })]), b = el.querySelector("button"), ol = el.querySelector("ol");
    T.check("a button that says whether it is open, and what it opens", b.textContent === "Ran 1 command, 1m 14s" && b.getAttribute("aria-expanded") === "false" && ol.hidden && b.getAttribute("aria-controls") === ol.id, b.outerHTML);
    b.click(); const open = !ol.hidden && b.getAttribute("aria-expanded") === "true"; b.click();
    T.check("...click by click", open && ol.hidden && b.getAttribute("aria-expanded") === "false");
    T.check("steps that were not kept are said in the list", /12 earlier steps not kept/.test(f("turnFold")([step()], { dropped: 12 }).querySelector("ol").textContent));
  });

  await scenario("a turn, from the send to the reply", async function () {
    const c = await boot();
    await c.start({ submitted: false, elapsed: 0 });
    T.check("before the agent has it: Sending", c.say()[0] === "Sending", c.say());
    await c.poll({ submitted: false, status: "Waking the model from sleep — about 30s…", elapsed: 4 });
    T.check("starting the model, with its seconds and what the server expects", c.say().join("|") === "Waking the model from sleep|4s|About 30s" && c.fig()[0].states.at(-1) === "starting", c.say());
    await c.poll({ elapsed: 6, status: "Waking the model from sleep — about 30s…" });      // the server leaves it standing
    T.check("thinking counts from when the agent got it, not from the send", c.say().join("|") === "Thinking||" && c.fig()[0].states.at(-1) === "thinking", c.say());
    await c.wait(1500);
    T.check("...and the seconds go on between two polls", c.say()[1] === "1s", c.say());
    await c.poll({ elapsed: 8.2, coming: { tool: "web_search", kind: "searching", label: "Searching the web" } });
    T.check("a call that is still being written is not said at once", c.say()[0] === "Thinking", c.say());
    await c.poll({ elapsed: 8.9, steps: [live(search({ at: 8.4 }))] });
    T.check("a search: figure, what, on what; under a second has no seconds", c.say().join("|") === "Searching the web||zebra finches" && c.fig()[0].states.at(-1) === "searching", c.say());
    T.check("...and it is not in the list as well", !c.rows().length);
    await c.wait(1000);
    T.check("...its seconds are the server's: elapsed - at, and the time since", c.say()[1] === "1s", c.say());
    const SRC = [{ host: "a.org", title: "", url: "https://a.org/" }];
    await c.poll({ elapsed: 10.6, steps: [search({ at: 8.4, ms: 1900, count: 8, sources: SRC }), live(step({ id: "s2", at: 10.4 }))] });
    T.check("what came of it stands there for a moment, and lights that many points", c.say().join("|") === "Searched the web|8 results|zebra finches" && c.fig()[0].hits.join() === "8" && !c.rows().length, [c.say(), c.fig()[0].hits, c.rows()]);
    await c.wait(750);
    T.check("then the next step has the line, and this one is a row with its source", c.say()[0] === "Running a command" && c.rows().join() === "Searched the web for zebra finches | 8 results1.9s" && c.m.querySelectorAll(".ts a").length === 1, [c.say(), c.rows()]);
    await c.poll({ elapsed: 12.4, text: "It", steps: [search({ at: 8.4, ms: 1900, count: 8, sources: SRC }), step({ id: "s2", at: 10.4, ms: 1500, exit: 0 })] });
    T.check("the reply is there at once, whatever the line still says", /It/.test(c.m.querySelector(".bubble.bot .md").textContent));
    await c.wait(750);
    T.check("Writing, under the words, in the same bubble", c.say()[0] === "Writing" && c.line().closest(".bubble").querySelector(".md").textContent === "It" && c.m.querySelectorAll(".bubble.bot").length === 1, c.say());
    T.check("one figure all the way: 44px, never two, never made again", c.figs.filter((x) => x.size === 44).length === 1 && c.fig().length === 1, c.figs.map((x) => [x.size, x.gone]));
    T.check("no hits for the command", c.fig()[0].hits.join() === "8");
    const steps = [search({ at: 8.4, ms: 1900, count: 8, sources: SRC }), step({ id: "s2", at: 10.4, ms: 1500, exit: 0 })];
    await c.poll({ elapsed: 14, done: true, ok: true, state: "done", text: "It is so.", reply: "It is so.", persisted: true, steps });
    await c.turn;
    T.check("the reply is there: one line over it, no live line, no figure, no clock", c.sum() === "Searched the web, ran 1 command, 3s" && !c.line() && !c.fig().length && !c.rows().length && !c.w.__intervals.some((i) => i.ms === 250), [c.sum(), c.rows()]);
    T.check("...in front of the reply", c.m.querySelector(".turn").nextElementSibling === c.m.querySelector(".bubble.bot"));
    const now = c.m.querySelector(".turn").innerHTML.replace(/turn-\d+/g, "");
    c.st.history = { messages: [{ role: "user", text: "q", ts: 1 }, { role: "bot", text: "It is so.", ts: 2, steps }, { role: "bot", text: "old", ts: 3 }] };
    await c.w.__run("loadHistory()"); await c.w.__tick();
    T.check("after a reload it is the same line with the same steps", c.m.querySelectorAll(".turn").length === 1 && c.m.querySelector(".turn").innerHTML.replace(/turn-\d+/g, "") === now, c.m.querySelector(".turn") && c.m.querySelector(".turn").textContent);
    T.check("...an older reply, stored before the steps, has none", c.m.querySelector(".turn").nextElementSibling.textContent.indexOf("It is so.") === 0);
    T.check("no page error", !c.w.__errors.length, c.w.__errors.map(String));
  });

  await scenario("nothing flashes by", async function () {
    const c = await boot(), seen = [];
    const look = () => { const s = c.say() && c.say()[0]; if (seen[seen.length - 1] !== s) seen.push(s); };
    await c.start({ elapsed: 1 }); look();
    const A = search({ at: 1.5 }), B = step({ id: "s2", tool: "read_file", detail: "a.md", at: 1.7, ms: 100 }), C = step({ id: "s3", tool: "read_file", detail: "b.md", at: 1.9, ms: 100 });
    await c.poll({ elapsed: 1.7, steps: [live(A)] }); look();
    await c.poll({ elapsed: 1.8, steps: [Object.assign({}, A, { ms: 200, count: 0 }), live(B)] }, 100); look();
    T.check("a step that ended after 100 ms of its line is still there", c.say()[0] === "Searched the web" || c.say()[0] === "Searching the web", c.say());
    await c.poll({ elapsed: 2.1, steps: [Object.assign({}, A, { ms: 200, count: 0 }), B, C] }, 300); look();
    T.check("...with its 'no results', which light nothing", c.say()[1] === "no results" && !c.fig()[0].hits.length, c.say());
    T.check("...and what came after it waits for it to go", !c.rows().length, c.rows());
    for (let i = 0; i < 4; i++) { await c.wait(250); look(); }
    T.check("steps that began and ended between two polls go straight to the list, in their order", c.rows().map((r) => r.split(" | ")[0]).join() === "Searched the web for zebra finches,Read a.md,Read b.md", c.rows());
    T.check("the line said each thing once, and never the ones that were over", seen.join() === "Thinking,Searching the web,Searched the web,Thinking", seen);
    // a state shorter than the hold
    await c.poll({ elapsed: 4, steps: [live(step({ id: "s9", at: 3.9 }))] }); look();
    await c.poll({ elapsed: 4.2, state: "approval", steps: [live(step({ id: "s9", at: 3.9 }))], approval: { approval_id: "a1", command: "npm test", description: "x" } }, 100);
    T.check("the approval does not wait for the hold: line and card in the same poll", c.say()[0] === "Waiting for your approval" && !!c.m.querySelector(".approval"), c.say());
  });

  await scenario("an approval", async function () {
    const c = await boot(), S = live(step({ at: 1 })), AP = { approval_id: "a1", command: "npm test", description: "x" };
    await c.start({ elapsed: 2, text: "First.", steps: [S] }); await c.wait(500);
    await c.poll({ elapsed: 3, text: "First.", state: "approval", steps: [S], approval: AP });
    T.check("waiting for you: the figure waits, no seconds, no step runs", c.say().join("|") === "Waiting for your approval||" && c.fig()[0].states.at(-1) === "waiting" && !c.rows().length, [c.say(), c.rows()]);
    T.check("...at the end of its reply, with the card right under it", !c.line().nextElementSibling && c.line().parentNode.nextElementSibling === c.m.querySelector(".approval"));
    const h = c.heard(), yes = c.m.querySelectorAll(".approval button")[0];
    yes.click(); await c.painted(); await c.wait(250); yes.click(); await c.w.__tick();
    T.check("a press before the card has been in view for half a second is no answer: it still waits for you, with both buttons", c.say()[0] === "Waiting for your approval" && c.m.querySelectorAll(".approval button").length >= 2 && yes.isConnected && !answered(c), [c.say(), answered(c)]);
    await c.wait(3000); await c.poll({ elapsed: 7, text: "First.", state: "approval", steps: [S], approval: AP });
    T.check("...and nothing else is said or counted while it waits", c.say()[1] === "" && c.heard() === h, [c.say(), c.heard()]);
    yes.click(); await c.w.__tick();
    T.check("approved: one answer went out", answered(c) === 1, answered(c));
    T.check("approved: the command runs, and its seconds do not count the wait", c.say().join("|") === "Running a command||npm test" && c.fig()[0].states.at(-1) === "running", c.say());
    await c.poll({ elapsed: 9, text: "First.", steps: [S] });
    T.check("...a second later 1s, not 8s", /^[12]s$/.test(c.say()[1]), c.say());

    const D = await boot();
    await D.start({ elapsed: 2, steps: [S] }); await D.wait(500);
    await D.poll({ elapsed: 3, state: "approval", steps: [S], approval: AP });
    D.m.querySelectorAll(".approval button")[1].click(); await D.w.__tick();
    T.check("denied: it says so at once", D.say().join("|") === "You denied it||" && D.fig()[0].states.at(-1) === "stopped", D.say());
    await D.poll({ elapsed: 4, steps: [step({ state: "blocked", ms: 3000 })] }); await D.wait(500);
    T.check("...then the row does, and the line goes on", D.say()[0] === "Thinking" && D.rows().join() === "Did not run npm test | not allowed", [D.say(), D.rows()]);

    // which step was denied is not known before it comes back
    const E = await boot(), O = live(search({ id: "s0", at: 0.5 }));
    await E.start({ elapsed: 2, steps: [O, S] }); await E.wait(500);
    await E.poll({ elapsed: 3, state: "approval", steps: [O, S], approval: AP });
    const put = E.rows().join();
    await E.poll({ elapsed: 5, state: "approval", steps: [search({ id: "s0", at: 0.5, count: 8, sources: [{ host: "a.org", title: "", url: "https://a.org/" }] }), S], status: "auto-approved: git push", approval: AP });
    T.check("while the card waits no row comes, goes or changes: its buttons stay where they are", E.rows().join() === put && !!E.m.querySelector(".approval"), [put, E.rows()]);
    E.m.querySelectorAll(".approval button")[1].click(); await E.w.__tick();
    await E.poll({ elapsed: 6, steps: [O, S] }); await E.poll({ elapsed: 7, steps: [O, S] }); await E.poll({ elapsed: 8, steps: [O, S] });
    T.check("denied, and nothing came back as not run: nothing is said not to have run", !/not run|denied/i.test(E.say()[0] + E.rows().join()) && /running/.test(E.rows().join()), [E.say(), E.rows()]);

    const F = await boot();
    await F.start({ elapsed: 2, steps: [S] });
    await F.poll({ elapsed: 3, state: "approval", steps: [S], approval: AP });
    await F.poll({ gone: true }); await F.turn;
    T.check("the job is gone: so is its card, with its buttons", !F.m.querySelector(".approval") && /was lost/.test(F.m.textContent), F.m.textContent);
  });

  await scenario("several steps at once", async function () {
    const c = await boot(), seen = [], A = search({ id: "a", at: 1, detail: "one", count: 8 }), B = search({ id: "b", at: 1.2, detail: "two", count: 3 }), C = step({ id: "c", at: 1.3, exit: 0 });
    const look = () => { const s = JSON.stringify([c.say()[0], c.rows().map((r) => r.split(" | ")[0])]); if (seen[seen.length - 1] !== s) seen.push(s); };
    const go = async (steps, at) => { await c.poll({ elapsed: at, steps }); look(); await c.wait(750); look(); };
    await c.start({ elapsed: 0.5 });
    for (const [s, t] of [[[live(A)], 1.5], [[live(A), live(B)], 2.5], [[A, live(B)], 3.5], [[A, B], 4.5]]) await go(s, t);
    const say = (s, ...r) => JSON.stringify([s, r]);
    T.check("two searches: each keeps its row from start to end, and the line says one thing", seen.join() === [say("Searching the web"),
      say("Searching the web", "Searching the web for one", "Searching the web for two"), say("Searching the web", "Searched the web for one", "Searching the web for two"),
      say("Thinking", "Searched the web for one", "Searched the web for two")].join(), seen);
    const D = await boot();
    await D.start({ elapsed: 2, steps: [live(A), live(C)] }); await D.wait(750);
    T.check("different ones: how many, and no one of them for all", D.say()[0] === "Doing 2 things at once" && D.say()[2] === "" && D.rows().length === 2, [D.say(), D.rows()]);
    await D.poll({ elapsed: 4, steps: [A, live(C)] }); await D.wait(750);
    T.check("...one is left: its own sentence, and both rows stay", D.say()[0] === "Running a command" && D.rows().length === 2 && /running/.test(D.rows()[1]), [D.say(), D.rows()]);
  });

  await scenario("words before a step", async function () {
    const c = await boot(), one = "Let me look. \u{1F600}", two = "It passes, now the lint.", n = Array.from(one).length, m = n + two.length;
    const see = () => [...c.m.children].filter((e) => e.matches(".bubble.bot,.turn")).map((e) => (e.matches(".turn") ? "[" + [...e.querySelectorAll(".ts-a")].map((x) => x.textContent) + "]" : (e.querySelector(".md") || { textContent: "" }).textContent.trim()) + (e.querySelector(".turn-now") ? "*" : "")).join(" ");
    const A = step({ id: "a", at: 2, exit: 0, after: n }), B = step({ id: "b", at: 5, detail: "npm run lint", after: m });
    await c.start({ elapsed: 1, text: one });
    const first = c.m.querySelector(".bubble.bot");
    await c.poll({ elapsed: 3, text: one, steps: [live(A)] }); await c.wait(750);
    T.check("the step comes under them, and they stay in their bubble", see() === one + " *" && first.isConnected && /Let me look/.test(first.textContent) && !first.querySelector(".turn-now"), see());
    await c.poll({ elapsed: 4, text: one + two, steps: [A] }); await c.wait(750);
    T.check("...the next words under the step", see() === one + " [Ran npm test] " + two + "*", see());
    await c.poll({ elapsed: 6, text: one + two, steps: [A, live(B)] }); await c.wait(750);
    T.check("...and so on: nothing that was read moves", see() === one + " [Ran npm test] " + two + " *" && c.m.querySelector(".bubble.bot") === first && c.say()[0] === "Running a command", see());
    c.w.__run("session='chat-b'"); await c.poll({ elapsed: 7, text: one + two, steps: [A, live(B)] });
    c.m.innerHTML = ""; c.w.__run("session='chat-a'"); await c.poll({ elapsed: 8, text: one + two, steps: [A, live(B)] }); await c.wait(750);
    T.check("away and back, the page drawn again: the same", see() === one + " [Ran npm test] " + two + " *" && c.fig().length === 1, see());
    await c.poll({ elapsed: 9, done: true, ok: true, state: "done", text: one + two + "Both pass.", reply: "Both pass.", persisted: true, steps: [A, B] }); await c.turn;
    T.check("over: one line and the reply", see() === "[Ran npm test,Ran npm run lint] Both pass." && c.sum() === "Ran 2 commands, 4s", [see(), c.sum()]);
    const D = await boot();
    await D.start({ elapsed: 1, text: one }); await D.poll({ elapsed: 3, text: one, steps: [step({ exit: 0 })] }); await D.wait(750);
    T.check("a dashboard that does not say what came first: the steps over the words, as before", D.m.querySelectorAll(".bubble.bot").length === 1 && D.m.querySelector(".turn").nextElementSibling === D.m.querySelector(".bubble.bot"));
  });

  await scenario("stopped, lost, gone", async function () {
    const c = await boot(), S = live(step({ at: 1 }));
    await c.start({ elapsed: 2, steps: [step({ id: "s0", at: 0.2, ms: 100, exit: 0, detail: "ls" }), S] }); await c.wait(500);
    await c.poll({ elapsed: 3, steps: [S], stopping: true, status: "stopping…" }); await c.wait(500);
    T.check("Stop: stopping, not running", c.say()[0] === "Stopping" && c.fig()[0].states.at(-1) === "stopped", c.say());
    await c.poll({ elapsed: 5, done: true, ok: false, stopped: true, state: "done", reply: "Stopped by you.", persisted: true, steps: [step({ at: 1, ms: null, unknown: true })] }); await c.turn;
    T.check("...its open step is not known, not done", c.sum() === "Ran 1 command, 1 step with no known result", c.sum());
    T.check("...and the reply is not an error", !c.m.querySelector(".err") && /Stopped by you/.test(c.m.textContent));
    c.st.history = { messages: [{ role: "bot", text: "Stopped by you.", ts: 2, err: true, stopped: true }, { role: "bot", text: "No answer.", ts: 3, err: true }] };
    await c.w.__run("loadHistory()"); await c.w.__tick();
    T.check("...nor after a reload; one that failed is", [...c.m.querySelectorAll(".bubble.err")].map((b) => b.textContent.trim()).join() === "No answer.", c.m.innerHTML);

    const L = await boot();
    await L.start({ elapsed: 2, steps: [S] }); await L.wait(750);
    L.w.fetch = () => Promise.reject(new Error("down"));
    await L.poll("down"); await L.poll("down");
    T.check("the dashboard does not answer twice: it says that, and counts no seconds", L.say().join("|") === "The dashboard is not answering||Trying again", L.say());

    const H = await boot();
    await H.start({ elapsed: 2, steps: [S] }); await H.wait(750);
    H.w.fetch = () => new Promise(() => {});
    await H.poll({}); const late = H.w.__timers.filter((t) => t.ms === 5000);
    T.check("(setup) one poll is out, with one limit", late.length === 1, H.w.__timers.map((t) => t.ms));
    if (late.length) { late[0].fn(); await H.wait(3000); }
    T.check("a poll that hangs for five seconds: the same, and no second is counted that nobody saw", H.say().join("|") === "The dashboard is not answering||Trying again", H.say());

    const Q = await boot(), after = "waiting for the agent to finish an earlier turn";
    await Q.start({ submitted: false, elapsed: 1, status: after }); await Q.wait(750);
    T.check("another turn of this conversation is still going: that is what it says", Q.say()[0] === "Waiting for the agent to finish an earlier turn", Q.say());
    await Q.poll({ elapsed: 6, status: after }); await Q.wait(750);
    T.check("...also once the agent has the message", Q.say()[0] === "Waiting for the agent to finish an earlier turn", Q.say());
    await Q.poll({ elapsed: 8, status: "" }); await Q.wait(750);
    T.check("...until its own turn begins", Q.say()[0] === "Thinking", Q.say());
    for (const [t, want] of [["\u{1F5DC} Compacting context \u2014 summarizing", "Compacting context"], ["agent error: could not compact the log", "Thinking"]]) {
      await Q.poll({ elapsed: 9, status: t }); await Q.wait(750);
      T.check("“" + t + "”: " + (want === "Thinking" ? "is not a compaction" : want), (Q.say()[0] === "Compacting context") === (want !== "Thinking"), Q.say());
    }

    const G = await boot();
    await G.start({ elapsed: 2, steps: [S] });
    await G.poll({ gone: true }); await G.turn;
    T.check("the job is gone: the step's end is not known, and the page says the job was lost", G.sum() === "Ran 1 command, 1 step with no known result" && /was lost/.test(G.m.textContent) && !G.line(), [G.sum(), G.m.textContent]);
  });

  await scenario("many steps, and coming back to them", async function () {
    const c = await boot(), all = Array.from({ length: 40 }, (x, i) => step({ id: "s" + i, detail: "cmd " + i, at: i, ms: 500, exit: 0 }));
    await c.start({ elapsed: 41, steps: all }); await c.wait(500);
    T.check("while it runs the last four are in sight, the others behind a button", c.rows().length === 4 && /cmd 39/.test(c.rows()[3]) && c.sum() === "36 earlier steps", [c.rows(), c.sum()]);
    const b = c.m.querySelector(".turn-sum"), r39 = [...c.m.querySelectorAll(".ts")].pop(); b.click();
    T.check("...that shows them, and says it is open", c.rows().length === 40 && b.getAttribute("aria-expanded") === "true");
    await c.poll({ elapsed: 42, steps: all });
    T.check("a poll with nothing new touches no row", [...c.m.querySelectorAll(".ts")].pop() === r39);
    c.w.__run("session='chat-b'"); await c.poll({ elapsed: 43, steps: all });
    T.check("another conversation is on screen: nothing of this turn is in it", !c.line() && !c.m.querySelector(".turn") && !c.fig().length);
    c.w.__run("session='chat-a'"); await c.poll({ elapsed: 44, steps: all });
    T.check("back: the line and the steps are there again, and nothing is read out twice", !!c.line() && c.rows().length === 40 && c.fig().length === 1 && !/cmd/.test(c.heard()), [c.rows().length, c.heard()]);
    await c.poll({ elapsed: 45, done: true, ok: true, state: "done", text: "R", reply: "R", persisted: true, steps: all, steps_dropped: 3 }); await c.turn;
    T.check("the owner had them open: they stay open; the number says what is missing, and no time", c.sum() === "Ran 40 commands and 3 more" && c.rows().length === 41 && /3 earlier steps not kept/.test(c.rows()[0]), [c.sum(), c.rows().length, c.rows()[0]]);
  });

  await scenario("a step the owner is in", async function () {
    const c = await boot(), all = Array.from({ length: 9 }, (x, i) => search({ id: "s" + i, detail: "q" + i, at: i, ms: 500, count: 1, sources: [{ host: "h" + i + ".org", title: "", url: "https://h" + i + ".org/" }] }));
    await c.start({ elapsed: 5, steps: all.slice(0, 4) }); await c.wait(500);
    const a = c.m.querySelector(".ts a"); a.focus();
    await c.poll({ elapsed: 9, steps: all }); await c.wait(500);
    T.check("it is not folded away while it has the focus, and the number does not count it", c.d.activeElement === a && !a.closest("[hidden]") && c.rows().length === 5 && c.sum() === "4 earlier steps", [c.rows().length, c.sum()]);
    c.d.getElementById("input").focus(); await c.poll({ elapsed: 10, steps: all.concat(step({ id: "z", at: 9.5 })) }); await c.wait(500);
    T.check("...afterwards it is one of them", c.rows().length === 4 && c.sum() === "6 earlier steps", [c.rows().length, c.sum()]);
  });

  await scenario("the end of a turn takes no focus from where the owner is", async function () {
    const c = await boot({ routes: { "/api/chat": { job: "J1" }, "/api/sessions": { sessions: [{ id: "chat-b", title: "Finches", ts: 1 }], total: 1 } } }), $ = (id) => c.d.getElementById(id);
    const over = { done: true, ok: true, state: "done", text: "R", reply: "R", persisted: true };
    const turn = async (at) => { c.st.poll = {}; $("input").value = "q"; const p = c.w.__run("sendMsg()"); await c.w.__tick(); await c.w.__tick(); await at(); await c.poll(over); await p; await c.w.__tick(); };
    c.w.__run("session='chat-a'"); await c.w.__run("renderChatSide()"); await c.w.__tick();
    let inp = null;
    await turn(async () => { const r = c.d.querySelector('.cs-item[data-sid="chat-b"]'); c.w.__run("cvRenameRow")(r, r.querySelector(".t"), "chat-b"); inp = c.d.activeElement; inp.value = "Fin"; });
    T.check("a name that is being typed in the sidebar goes on", !!inp && inp.className === "cs-rename" && c.d.activeElement === inp && inp.isConnected && inp.value === "Fin", c.d.activeElement && (c.d.activeElement.id || c.d.activeElement.className));
    inp.blur(); await c.w.__tick();
    await turn(async () => { $("stopbtn").focus(); });
    T.check("from Stop, which is gone, it goes to the message field", c.d.activeElement === $("input"), c.d.activeElement && c.d.activeElement.id);
  });

  await scenario("a conversation opens at its end", async function () {
    const c = await boot(); Object.defineProperty(c.m, "scrollHeight", { configurable: true, get: () => 100 * c.m.children.length });
    c.st.history = { messages: [{ role: "user", text: "q", ts: 1 }, { role: "bot", text: "a", ts: 2, steps: [step({ exit: 0 })] }] };
    await c.w.__run("loadHistory()"); await c.w.__tick();
    T.check("...also when its last reply has a line of steps", c.m.children.length === 3 && c.m.scrollTop === 300, [c.m.children.length, c.m.scrollTop]);
  });

  await scenario("VoiceOver", async function () {
    const c = await boot(), heard = [];
    await c.start({ elapsed: 0 }); const box = c.d.getElementById("turn-live");
    T.check("a polite status line of its own", box.getAttribute("role") === "status" && box.getAttribute("aria-live") === "polite" && c.heard() === "Thinking", c.heard());
    let last = ""; const hear = () => { if (c.heard() !== last) heard.push(last = c.heard()); };
    hear();
    const A = search({ at: 1 }), B = step({ id: "s2", at: 4, detail: "ls" });
    for (const p of [{ elapsed: 1.5, steps: [live(A)] }, { elapsed: 2.2, steps: [live(A)] }, { elapsed: 2.9, steps: [live(A)] }, { elapsed: 3.6, steps: [Object.assign({}, A, { count: 8 })] }, { elapsed: 4.3, steps: [Object.assign({}, A, { count: 8 }), live(B)] },
      { elapsed: 5, steps: [Object.assign({}, A, { count: 8 }), live(B)] }, { elapsed: 5.7, steps: [Object.assign({}, A, { count: 8 }), B] }]) { await c.poll(p); hear(); for (let i = 0; i < 2; i++) { await c.wait(250); hear(); } }
    T.check("each step once, as it starts", heard.join(" / ") === "Thinking / Searching the web: zebra finches / Running a command: ls", heard);
    T.check("the figure is not read, and the seconds are in no live region", c.line().querySelector(".fig").getAttribute("aria-hidden") === "true" && !c.line().closest("[aria-live]"));
  });

  await scenario("a dashboard from before the steps", async function () {
    const c = await boot(), old = (o) => Object.assign({ steps: undefined, coming: undefined, elapsed: undefined, submitted: undefined }, o);
    await c.start(old({ status: "using web_search" })); await c.wait(500);
    T.check("the status is all there is: the tool, no detail", c.say()[0] === "Searching the web" && c.say()[2] === "", c.say());
    await c.wait(2000);
    T.check("...with the page's own seconds", c.say()[1] === "2s", c.say());
    await c.poll(old({ status: "", text: "Hi" })); await c.wait(750);
    T.check("...and no step is made up when it is over", c.say()[0] === "Writing" && !c.rows().length && !c.m.querySelector(".turn"), [c.say(), c.rows()]);
    await c.poll(old({ done: true, state: "done", text: "Hi", reply: "Hi", persisted: true })); await c.turn;
    T.check("...nor a line for the turn", !c.m.querySelector(".turn") && !c.line());
  });

  await scenario("Claude has the question too", async function () {
    const deep = { state: "thinking", depth: "quick" }; let late = { ok: true, deep };
    const c = await boot({ aux: ["aux_agent.js"], routes: { "/api/claude/autoroute/job": () => late } });
    await c.start({ elapsed: 2, text: "Local", deep });
    await c.poll({ elapsed: 2.7, done: true, ok: true, state: "done", text: "Local", reply: "Local", persisted: true, deep }); await c.turn;
    T.check("the reply is there, Claude is not: the live line under it, with the figure and the seconds", c.say()[0] === "Asking Claude" && c.say()[1] === "2s" && c.fig().length === 1 && c.fig()[0].states.at(-1) === "claude" && !c.m.querySelector(".deepcard"), [c.say(), c.figs.map((x) => x.states)]);
    late = { ok: true, deep: { state: "done", ok: true, text: "Claude's view", model: "sonnet", ms: 7000 } };
    const due = c.w.__timers.filter((t) => t.ms === 1000); due.forEach((t) => c.w.__timers.splice(c.w.__timers.indexOf(t), 1)); due.forEach((t) => t.fn()); await c.w.__tick(); await c.w.__tick();
    T.check("its answer takes the line's place", !c.line() && !c.fig().length && /Claude's view/.test(c.m.querySelector(".deepcard").textContent), c.m.textContent);
    T.check("no page error", !c.w.__errors.length, c.w.__errors.map(String));
  });

  T.done();
})();
