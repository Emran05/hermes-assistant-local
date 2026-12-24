// Re-audit 2026-12-21, the closing round for index.html and the hub cards. The
// real page runs in the mini DOM against a fake API; no dashboard.
//   * one failed /api/hub says nothing about the MODEL: the pill keeps its
//     verdict (the hub's own note says the hub did not answer)
//   * every loader survives an HTTP 500, a body that is not JSON and a body of
//     the wrong shape: nothing thrown, nothing already shown wiped
//   * a conversation that did not load says so, with a Retry that keeps focus
//   * a save or a Retry that redraws its control puts the focus back
//   * the small ones: dated "as of", the Needs-you inbox on a failed reload,
//     the usage cap's save, the pop-out title
"use strict";
const fs = require("fs");
const { bootDashboard, harness, computedValue, DEFAULT_MODELS } = require("./_a11y_dom.js");
const T = harness();
async function scenario(name, fn) {
  console.log(name);
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}
const TITLES = { weather: "Weather", markets: "Markets", clock: "Clock", quicklinks: "Quick Links" };
function hub(data) {
  const widgets = {};
  Object.keys(data).forEach((id) => { widgets[id] = { meta: { title: TITLES[id] || id, size: "card", cat: "life", icon: "spark" }, data: data[id] }; });
  return JSON.parse(JSON.stringify({ order: Object.keys(data), model_online: true, widgets: widgets }));
}
const models = (o) => Object.assign(JSON.parse(JSON.stringify(DEFAULT_MODELS)), o || {});
const E500 = { __status: 500, body: { error: "internal error" } };
const noToast = (w) => { delete w.toast; };
// C_INDEX_HTML=<file> runs the same checks against another copy of the page
const OLD = process.env.C_INDEX_HTML ? fs.readFileSync(process.env.C_INDEX_HTML, "utf8") : undefined;
const boot = (routes, aux) => bootDashboard({ routes: routes, before: noToast, aux: aux || [], html: OLD });
const run = async (w, code) => { const r = await w.__run(code); await w.__tick(); return r; };
const lost = []; process.on("unhandledRejection", (e) => { lost.push(String(e && e.message || e)); });

(async function main() {
  await scenario("a hub that failed is not a model that is down", async () => {
    const w = await boot({ "/api/models": models({ paused: false, idle_suspended: false }), "/api/hub": hub({ clock: {} }) });
    await run(w, "loadModels()");
    const word = () => w.document.getElementById("p-model-t").textContent, before = word(), v = w.__run("modelVerdict()");
    w.__routes["/api/hub"] = E500;
    await run(w, "renderHub()"); await run(w, "refreshHub()");
    T.check("the verdict and the pill's word stay as they were", w.__run("modelVerdict()") === v && word() === before && !/offline/i.test(word()), [v, w.__run("modelVerdict()"), before, word()]);
    w.__routes["/api/hub"] = { __reject: "Failed to fetch" };
    await run(w, "renderHub()");
    T.check("...with no answer at all too", w.__run("modelVerdict()") === v && !/offline/i.test(word()), word());
  });

  await scenario("a pause outlives one bad /api/models", async () => {
    const w = await boot({ "/api/models": models({ paused: true }) });
    await run(w, "loadModels()");
    const word = () => w.document.getElementById("p-model-t").textContent;
    T.check("paused to begin with", /^paused$/i.test(word()), word());
    for (const bad of [E500, { hello: 1 }, "<html>Bad gateway</html>"]) {
      w.__routes["/api/models"] = bad; await run(w, "loadModels()");
      T.check("still paused after " + JSON.stringify(bad).slice(0, 30), /^paused$/i.test(word()), word());
    }
  });

  await scenario("no loader throws on a bad answer", async () => {
    for (const [name, bad] of [["HTTP 500", E500], ["a page that is not JSON", "<html>Bad gateway</html>"], ["the wrong shape", { hello: 1 }], ["null", null], ["no answer", { __reject: "Failed to fetch" }]]) {
      const w = await boot(); const n = lost.length;
      Object.keys(w.__routes).forEach((k) => { w.__routes[k] = bad; });
      ["/api/hub", "/api/models", "/api/sessions", "/api/history", "/api/console", "/api/actions", "/api/sys", "/api/capabilities"].forEach((k) => { w.__routes[k] = bad; });
      const threw = [];
      for (const fn of ["renderHub()", "refreshHub()", "loadModels()", "loadSessions()", "loadHistory()", "renderChatSide()", "loadConsole()"]) {
        try { await run(w, fn); } catch (e) { threw.push(fn + ": " + (e && e.message)); }
      }
      await w.__tick(); await new Promise((r) => setImmediate(r));
      T.check(name + ": no loader throws or rejects", threw.length === 0 && lost.length === n, threw.concat(lost.slice(n)));
    }
  });

  await scenario("a conversation that did not load", async () => {
    const w = await boot({ "/api/history": E500, "/api/sessions": { sessions: [{ id: "chat-a", title: "First" }], total: 1 } }); const d = w.document;
    w.__run("session='chat-a'"); await run(w, "renderChatSide()");
    const got = await run(w, "loadHistory()"), msgs = d.getElementById("msgs");
    T.check("says so in one line with Retry, and answers false", got === false && /^Could not load this conversation\s*Retry$/.test(msgs.textContent.replace(/\s+/g, " ").trim()), msgs.textContent);
    T.check("...no exception name, no code", !/Error|500/.test(msgs.textContent));
    w.__routes["/api/history"] = { messages: [{ role: "user", text: "Hello there" }] };
    msgs.querySelector("button").click(); await w.__tick();
    T.check("...and Retry draws the conversation", /Hello there/.test(msgs.textContent) && !/Could not load/.test(msgs.textContent), msgs.textContent);
    w.__routes["/api/sessions"] = E500; await run(w, "renderChatSide()");
    const side = d.getElementById("cs-convos").textContent;
    T.check("a list that did not reload keeps the rows it has", /First/.test(side), side);
  });

  await scenario("a saved city keeps the keyboard", async () => {
    let posts = 0;
    const w = await boot({ "/api/hub": hub({ weather: { configured: true, city: "Paris", temp: 50, desc: "Clear" } }), "/api/settings": () => { posts++; return { ok: true }; } });
    const d = w.document, card = () => d.querySelector('#wgrid .w[data-id="weather"]');
    const b = card().querySelector(".wcitychg"); b.focus(); w.__click(b);
    const f = card().querySelector(".wcity"); f.value = "Rome"; posts = 0;
    w.__key(f, "Enter", { repeat: true }); await w.__tick();
    T.check("a held Enter saves nothing", posts === 0, posts);
    w.__routes["/api/hub"] = hub({ weather: { configured: true, city: "Rome", temp: 61, desc: "Clear" } });
    w.__key(f, "Enter"); await w.__tick(); await w.__tick();
    T.check("saved once, the tile redrawn", posts === 1 && /61/.test(card().textContent), [posts, card().textContent]);
    T.check("...focus on the city it changed, not the page", d.activeElement === card().querySelector(".wcitychg"), d.activeElement && d.activeElement.className);
  });

  await scenario("the hub's Retry", async () => {
    const w = await boot({ "/api/hub": E500 }); const d = w.document;
    await run(w, "renderHub()");
    const r = d.querySelector(".hubnote button"); T.check("a hub that never arrived offers Retry", !!r);
    w.__routes["/api/hub"] = hub({ clock: {}, quicklinks: { links: [] } });
    r.focus(); r.click(); await w.__tick(); await w.__tick();
    T.check("...and once it worked the focus is on the first card's title", d.activeElement === d.querySelector("#wgrid .w-title"), d.activeElement && (d.activeElement.className || d.activeElement.tagName));
  });

  await scenario("dates and names", async () => {
    const w = await boot(), at = (ms) => w.__run("asOf(" + ms / 1000 + ")");
    const now = new Date(), y = now.getFullYear();
    T.check("today: the time alone", /^as of \d{1,2}:\d\d [AP]M$/.test(at(now.getTime())), at(now.getTime()));
    const old = new Date(y - 1, 11, 21, 16, 10).getTime();
    T.check("another year: 'Dec 21, " + (y - 1) + "' and a 12-hour time", new RegExp("^as of Dec 21, " + (y - 1) + ", 4:10 PM$").test(at(old)), at(old));
    const d3 = new Date(now.getTime() - 3 * 864e5);
    if (d3.getFullYear() === y) T.check("another day this year: no year", /^as of [A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d\d [AP]M$/.test(at(d3.getTime())), at(d3.getTime()));
    const say = (r) => { const e = w.document.createElement("div"); w.__e = e; w.__x = { available: false, reason: r }; w.__run("popFail(__e,'claude_usage',popWhy(__x))"); return e.textContent; };
    T.check("a raw exception as a reason is a failure, and is not printed", w.__run("popWhy({available:false,reason:'PermissionError: [Errno 13]'})") !== null && !/Error|Errno/.test(say("PermissionError: [Errno 13]")), say("PermissionError: [Errno 13]"));
    T.check("...a plain reason is still the renderer's to say", w.__run("popWhy({available:false,reason:'icalBuddy not installed'})") === null);
    T.check("the Needs-you pop-out has its own title before the hub answered", w.__run("WIDGET_META.needsyou.title") === "Needs you");
  });

  await scenario("Settings: Retry keeps the keyboard", async () => {
    const w = await boot({ "/api/capabilities": E500 }); const d = w.document, line = () => d.getElementById("mind-line");
    w.__run("setView('mind')"); await run(w, "loadCapabilities()");
    const r = line().querySelector(".mx-retry"); T.check("the failure has a Retry", !!r && !/Error|500/.test(line().textContent), line().textContent);
    r.focus(); r.click(); await w.__tick(); await w.__tick();
    T.check("still failing: the focus is on the new Retry", d.activeElement === line().querySelector(".mx-retry") && /^Retry$/.test(d.activeElement.textContent), d.activeElement && d.activeElement.tagName);
  });

  await scenario("a pop-out whose details failed over a tile that has data", async () => {
    let exp = null, posts = 0;
    const w = await boot({ "/api/hub": hub({ weather: { configured: true, city: "Paris", temp: 50, desc: "Clear" } }), "/api/expand": () => exp, "/api/settings": () => { posts++; return { ok: true }; } });
    const d = w.document, body = () => d.querySelector("#wpop-sheet .w-body"), line = () => body().querySelector(".popfail span").textContent;
    await run(w, "renderHub()");
    for (const [why, want] of [["Could not load weather (timed out)", "Could not load the details (timed out)"], ["weather fetch failed (URLError)", "Could not load the details"], ["OperationalError", "Could not load the details"], ["city 'Xy' not found", "City 'Xy' not found"]]) {
      exp = { rich: true, error: why }; await run(w, "openPop('weather')");
      T.check(why + " -> " + want, line() === want && /50/.test(body().textContent), line());
    }
    exp = { rich: true, error: "Could not load weather" }; await run(w, "openPop('weather')");
    body().querySelector(".wcitychg").click(); await w.__tick();
    const f = body().querySelector(".wcity"); T.check("the tile's city opens the same field there", !!f);
    exp = { rich: true, city: "Rome", current: { temp: 61, desc: "Clear", feels: 60, humidity: 1, wind: 1, wind_dir: "N", uv: 0, pressure: 1, cloud: 0, precip: 0, code: 0, is_day: true }, hours: [], days: [] };
    f.value = "Rome"; w.__key(f, "Enter"); await w.__tick(); await w.__tick();
    T.check("...and a good save asks the pop-out again", posts === 1 && /61°/.test(body().textContent) && !body().querySelector(".popfail"), [posts, body().textContent.slice(0, 80)]);
  });

  await scenario("the usage cap's save", async () => {
    const w = await boot({ "/api/claude_usage/config": E500 }, ["aux_claude_usage.js"]); const d = w.document, el = d.createElement("div"); d.body.appendChild(el);
    w.__el = el; w.__run("EXPAND_RENDER.claude_usage(__el,{rich:true,available:true,cap:1000,windows:{},window:{total:10},days:[],models:[],projects:[]})");
    const inp = el.querySelector("#cu-cap"), go = el.querySelector("#cu-cap-go"), msg = () => el.querySelector("#cu-cap-msg").textContent;
    inp.value = "250000"; go.focus(); go.click(); await w.__tick();
    T.check("a refused save keeps the figure, says so beside it, leaves the button usable", inp.value === "250000" && msg() === "Could not save the soft cap" && go.textContent === "Save" && go.getAttribute("aria-disabled") !== "true" && d.activeElement === go, [inp.value, msg(), go.textContent]);
    w.__routes["/api/claude_usage/config"] = { __reject: "Failed to fetch" };
    go.click(); await w.__tick();
    T.check("no answer reads as no answer", msg() === "The dashboard did not answer", msg());
  });

  await scenario("the Needs-you inbox keeps its rows when a reload fails", async () => {
    const item = { id: "message:1", source: "message", title: "Dana", preview: "Can you send it by five?", bucket: "now", reason: "asks a question", ts: Date.now() / 1000 };
    const data = { ok: true, now: [item], today: [], later: [], never_count: 0, counts: { now: 1, today: 0, later: 0, never: 0 }, sources: { message: true }, metrics: {} };
    const w = await boot({ "/api/hub": hub({ needsyou: data }), "/api/needsyou": E500, "/api/needsyou/act": { ok: true }, "/api/needsyou/seen": { ok: true } }, ["aux_needsyou.js"]);
    await run(w, "renderHub()");
    const card = () => w.document.querySelector('#wgrid .w[data-id="needsyou"] .w-body');
    T.check("the row is there", /Dana/.test(card().textContent), card().textContent);
    const done = [...card().querySelectorAll("button")].find((b) => /snooze/i.test(b.textContent) || /snooze/i.test(b.getAttribute("aria-label") || "")) ||
      [...card().querySelectorAll("button")].find((b) => /done/i.test(b.textContent));
    T.check("...with its actions", !!done);
    done.click(); await w.__tick(); await w.__tick();
    T.check("an error answer is not drawn as an empty inbox", !/Nothing needs you/.test(card().textContent), card().textContent);
    T.check("a bordered action is 32px drawn, 40px to press", /-5px 0/.test((computedValue(w, card().querySelector(".ny-b"), "inset", "::after") || {}).value || w.document.head.textContent.match(/\.ny-b::after\{[^}]*\}/) || ""), w.document.head.textContent.match(/\.ny-b::after\{[^}]*\}/));
  });
  await new Promise((r) => setImmediate(r));
  T.check("nothing was left rejected", lost.length === 0, lost);
  T.done();
})();
