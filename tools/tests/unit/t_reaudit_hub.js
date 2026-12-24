// Re-audit fixes, the Hub (2026-12-21). The real index.html runs in the mini
// DOM against a fake API:
//   fail-hub-0  a tile whose data did not arrive says so, never its empty state
//   fail-hub-2  a first /api/hub that fails or is slow is not a blank page
//   fail-hub-3  a dashboard that stops answering is said, and clears
//   fail-hub-6  Reminders asks for access only when macOS refused it
// and the smaller ones: Add widget, the empty Hub, long lists, prices, paths,
// the weather city, focus after a Remove, counts.
"use strict";
const { bootDashboard, harness } = require("./_a11y_dom.js");
const T = harness();
async function scenario(name, fn) {
  console.log(name);
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 3).join(" | ")); }
}
const TITLES = { weather: "Weather", markets: "Markets", crypto: "Crypto", notes: "Scratchpad", hackernews: "Tech News",
  quicklinks: "Quick Links", agent_pulse: "Agent Pulse", reminders: "Reminders", system: "System", tasks: "Tasks",
  folders: "Folder Access", today: "Today", clock: "Clock", battery: "Battery", github: "GitHub Trending" };
function hub(data) {
  const widgets = {};
  Object.keys(data).forEach((id) => { widgets[id] = { meta: { title: TITLES[id] || id, size: "card", cat: "life", icon: "spark" }, data: data[id] }; });
  return JSON.parse(JSON.stringify({ order: Object.keys(data), model_online: true, widgets: widgets }));
}
const SYS = { cpu_pct: 12, ram_pct: 40, disk_pct: 50, disk_free: "500 GB", uptime: "1d" };
const boot = (routes, before) => bootDashboard({ routes: Object.assign({ "/api/sys": SYS }, routes), before: before });
const card = (w, id) => w.document.querySelector('#wgrid .w[data-id="' + id + '"]');
const text = (w, id) => card(w, id).querySelector(".w-body").textContent;
const meta = (w, id) => card(w, id).querySelector(".meta").textContent;
const run = async (w, code) => { w.__run(code); await w.__tick(); };
const DOWN = { __reject: "Failed to fetch" }, E500 = { __status: 500, body: { error: "internal error" } };

(async function main() {
  await scenario("a tile whose data did not arrive", async () => {
    const w = await boot({ "/api/hub": hub({
      weather: { configured: true, city: "Paris", error: "URLError", detail: "x" }, markets: { error: "TimeoutError" },
      notes: { error: "not available" }, quicklinks: { error: "KeyError" }, hackernews: { error: "Could not load tech news (no connection)" },
      agent_pulse: { error: "slow" }, crypto: { error: "TimeoutError", coins: [{ id: "bitcoin", price: 97123.4, pct: 1 }] }, battery: null }) });
    T.check("weather names the cause in words", text(w, "weather") === "Could not load weather (no connection)", text(w, "weather"));
    T.check("markets says it timed out, not 'No symbols'", text(w, "markets") === "Could not load markets (timed out)", text(w, "markets"));
    T.check("an unknown cause adds nothing", text(w, "quicklinks") === "Could not load quick links", text(w, "quicklinks"));
    T.check("the server's own sentence is kept as it is", text(w, "hackernews") === "Could not load tech news (no connection)", text(w, "hackernews"));
    T.check("the Scratchpad shows no empty editor", !card(w, "notes").querySelector("textarea") && text(w, "notes") === "Could not load scratchpad", text(w, "notes"));
    T.check("a provider still working reads Loading", text(w, "agent_pulse") === "Loading…", text(w, "agent_pulse"));
    T.check("a payload that has rows still draws them", /bitcoin/.test(text(w, "crypto")), text(w, "crypto"));
    T.check("no exception name reaches the page", !/Error\b/.test(w.document.getElementById("wgrid").textContent));
    T.check("no card claims an empty state", !/No symbols|No stories|No links/.test(w.document.getElementById("wgrid").textContent));

    w.__routes["/api/hub"] = hub({ weather: { configured: true, error: "city 'Xy' not found" }, markets: { quotes: [{ symbol: "A", error: true }, { symbol: "B", error: true }] } });
    await run(w, "renderHub()");
    T.check("tickers without one price between them are a failure too", text(w, "markets") === "Could not load markets", text(w, "markets"));
    T.check("a city that was not found offers another", !!card(w, "weather").querySelector("button.wcitychg"), text(w, "weather"));

    // "slow" never wipes a tile that has something to show; it is asked again
    w.__routes["/api/hub"] = hub({ markets: { quotes: [{ symbol: "AAPL", price: 200, pct: 1 }] } });
    await run(w, "renderHub()");
    w.__routes["/api/hub"] = hub({ markets: { error: "slow" } });
    await run(w, "refreshHub()");
    T.check("a slow answer keeps the rows already shown", /AAPL/.test(text(w, "markets")), text(w, "markets"));
    const n = w.__fetches.filter((f) => f.url === "/api/hub").length;
    w.__routes["/api/hub"] = hub({ markets: { quotes: [{ symbol: "MSFT", price: 1, pct: 1 }] } });
    w.__flushTimers(1); await w.__tick();
    T.check("...and is asked again without waiting for the minute", w.__fetches.filter((f) => f.url === "/api/hub").length > n && /MSFT/.test(text(w, "markets")), text(w, "markets"));

    w.__routes["/api/hub"] = hub({ markets: { quotes: [{ symbol: "AAPL", price: 200, pct: 1 }], stale_since: Math.floor(Date.now() / 1000) - 5 } });
    await run(w, "refreshHub()");
    T.check("kept data says from when", /^as of \d+:\d\d [AP]M$/.test(meta(w, "markets")), meta(w, "markets"));
  });

  await scenario("unsaved Scratchpad text outlives a failed read", async () => {
    const w = await boot({ "/api/hub": hub({ notes: { text: "one", rev: 1 } }) });
    const ta = card(w, "notes").querySelector("textarea");
    ta.focus(); ta.value = "one and more";
    ta.dispatchEvent(new w.Event("input", { bubbles: true }));
    w.__routes["/api/hub"] = hub({ notes: { error: "TimeoutError" } });
    await run(w, "renderHub()");
    const now = card(w, "notes").querySelector("textarea");
    T.check("the editor and its text are still there", !!now && now.value === "one and more", now && now.value);
  });

  await scenario("the first /api/hub fails", async () => {
    let gate = null;
    const w = await boot({ "/api/hub": () => new Promise((r) => { gate = r; }) });
    const grid = w.document.getElementById("wgrid");
    T.check("a quick load shows nothing extra", grid.textContent.trim() === "", grid.textContent);
    w.__flushTimers(1);
    T.check("a slow one says Loading", grid.textContent === "Loading…", grid.textContent);
    w.__routes["/api/hub"] = E500; gate(E500); await w.__tick();
    T.check("a 500 is one line and Retry", /^The dashboard is not answering/.test(grid.textContent) && !!grid.querySelector("button"), grid.textContent);
    T.check("...and is never taken for a hub", !w.lastHub);
    w.__routes["/api/hub"] = DOWN;
    grid.querySelector("button").focus(); w.__click(grid.querySelector("button")); await w.__tick();
    const b = grid.querySelector("button");
    T.check("a failed Retry offers it again, focus kept", !!b && b.textContent === "Retry" && w.document.activeElement === b, b && b.textContent);
    w.__routes["/api/hub"] = hub({ clock: {} });
    await run(w, "refreshHub()");
    T.check("the normal poll brings the Hub up", !!card(w, "clock") && !/not answering/.test(grid.textContent));
    T.check("no page error on the way", w.__errors.length === 0, String(w.__errors[0]));
  });

  await scenario("the dashboard stops answering after the Hub loaded", async () => {
    const w = await boot({ "/api/hub": hub({ system: SYS }) });
    const note = w.document.getElementById("hubctl-note");
    T.check("System is live and the row says nothing", /live/.test(meta(w, "system")) && note.hidden === true);
    const bars = () => Array.from(card(w, "system").querySelectorAll(".sysm")).map((i) => i.style.getPropertyValue("--p")).join();
    const before = bars();
    w.__routes["/api/sys"] = E500; w.__routes["/api/hub"] = E500;
    await run(w, "liveSystem()"); await run(w, "liveSystem()");
    T.check("two misses are not an outage", /live/.test(meta(w, "system")) && note.hidden === true);
    await run(w, "liveSystem()");
    T.check("the third turns live into not updating", meta(w, "system") === "not updating", meta(w, "system"));
    T.check("the row says it, with the time of the data", /^Dashboard not answering — showing data from \d+:\d\d [AP]M$/.test(note.textContent) && !note.hidden, note.textContent);
    T.check("an error body never blanks the meters", bars() === before, bars());
    await run(w, "refreshHub()");
    T.check("a failed refresh keeps the cards", !!card(w, "system"));
    w.__routes["/api/sys"] = SYS; w.__routes["/api/hub"] = hub({ system: SYS });
    await run(w, "liveSystem()");
    T.check("the next good answer clears both", /live/.test(meta(w, "system")) && note.hidden === true && note.textContent === "", meta(w, "system") + "|" + note.textContent);
    w.__routes["/api/hub"] = DOWN;
    await run(w, "refreshHub()");
    T.check("one missed hub poll is not said", note.hidden === true);
    await run(w, "refreshHub()");
    T.check("two are", note.hidden === false);
    w.__routes["/api/hub"] = hub({ system: SYS });
    await run(w, "refreshHub()");
    T.check("...until the hub answers", note.hidden === true);
  });

  await scenario("Reminders", async () => {
    const w = await boot({ "/api/hub": hub({ reminders: { available: false, reason: "Reminders did not answer in time" } }) });
    T.check("a timeout is not called a missing permission", text(w, "reminders") === "Reminders did not answer in time", text(w, "reminders"));
    w.__routes["/api/hub"] = hub({ reminders: { available: false, grant: true, reason: "x" } });
    await run(w, "refreshHub()");
    T.check("a refusal names the pane that grants it", /Privacy & Security → Automation/.test(text(w, "reminders")), text(w, "reminders"));
    w.__routes["/api/hub"] = hub({ reminders: { available: false } });
    await run(w, "refreshHub()");
    T.check("an older server's bare answer claims neither", /did not answer in time\. If macOS asked/.test(text(w, "reminders")), text(w, "reminders"));
  });

  await scenario("Add widget and the empty Hub", async () => {
    const w = await boot({ "/api/hub": hub({}), "/api/catalog": E500 }, (x) => { delete x.toast; });
    w.__run("window.__say=[];{const t=toast;toast=function(m){window.__say.push(m);return t.apply(null,arguments);};}");
    T.check("an empty Hub says how to fill it", /^No widgets on your Hub/.test(w.document.getElementById("wgrid").textContent));
    const add = w.document.getElementById("add-widget"), wc = w.document.getElementById("wcenter");
    w.__click(add); await w.__tick();
    T.check("a failed catalog is said and opens nothing", wc.hidden === true && /^Could not load the widget list/.test(w.__say[0] || ""), w.__say);
    w.__routes["/api/catalog"] = { catalog: [{ id: "clock", title: "Clock", cat: "system", icon: "clock", size: "card" }] };
    w.__routes["/api/layout"] = E500;
    w.__click(add); await w.__tick();
    const tile = w.document.querySelector('#wc-grid [data-id="clock"]');
    w.__click(tile); await w.__tick();
    T.check("a refused add is said and stays unmarked", !tile.classList.contains("on") && /^Could not add that widget/.test(w.__say[1] || ""), w.__say);
  });

  await scenario("long lists, paths, prices, counts", async () => {
    const tasks = []; for (let i = 0; i < 40; i++) tasks.push({ id: "t" + i, text: "Task " + i, done: i < 3 });
    const events = []; for (let i = 0; i < 9; i++) events.push({ time: "9:0" + i, title: "E" + i });
    const w = await boot({ "/api/hub": hub({ tasks: { tasks: tasks }, today: { available: true, events: events }, folders: { dirs: ["/Users/me/Downloads"] },
      markets: { quotes: [{ symbol: "BRK-A", price: 1234567.89, pct: 1 }, { symbol: "AAPL", price: 1234.5, pct: 1 }] } }) });
    const tl = card(w, "tasks"), more = tl.querySelector(".w-more");
    T.check("a long task list shows eight open tasks and the rest as one row", tl.querySelectorAll(".task").length === 8 && !tl.querySelector(".task.done") && more && more.textContent === "+32 more", more && more.textContent);
    T.check("...while the head still counts every open one", meta(w, "tasks") === "37 open", meta(w, "tasks"));
    w.__click(more); await w.__tick();
    T.check("+N more opens the pop-out", w.document.getElementById("wpop").hidden === false);
    T.check("one leftover row is just shown", card(w, "today").querySelectorAll(".ev").length === 9 && !card(w, "today").querySelector(".w-more"));
    const p = card(w, "folders").querySelector(".path");
    T.check("a folder path keeps its leading slash in place", p.textContent === "\u200e/Users/me/Downloads" && p.title === "/Users/me/Downloads" && card(w, "folders").querySelector(".rmdir").getAttribute("data-p") === "/Users/me/Downloads");
    T.check("a seven-digit price drops its cents, a small one keeps them", /1,234,568/.test(text(w, "markets")) && /1,234\.50/.test(text(w, "markets")), text(w, "markets"));
    T.check("counts have one ladder and no 1000.0k", w.__run("[999,999950,1295669141,2.5e12].map(kfmt).join()") === "999,1.0M,1.3B,2.5T", w.__run("[999,999950,1295669141,2.5e12].map(kfmt).join()"));
  });

  await scenario("the weather city, by keyboard", async () => {
    const w = await boot({ "/api/hub": hub({ weather: { configured: true, city: "Paris", temp: 50, desc: "Clear" } }) });
    const b = card(w, "weather").querySelector("button.wcitychg");
    T.check("the city is a real button", !!b && /change city/.test(b.getAttribute("aria-label")));
    b.focus(); w.__click(b);
    let f = card(w, "weather").querySelector(".wcity");
    T.check("it opens the field with the city in it, focused", !!f && f.value === "Paris" && w.document.activeElement === f);
    await run(w, "refreshHub()");
    T.check("a refresh does not close it", !!card(w, "weather").querySelector(".wcity"));
    w.__routes["/api/settings"] = E500; f.value = "Rome";
    w.__key(f, "Enter"); await w.__tick();
    const err = card(w, "weather").querySelector('[role="alert"]');
    T.check("a refused save keeps the text and says why", f.value === "Rome" && err && err.textContent === "The dashboard did not answer", err && err.textContent);
    w.__key(f, "Escape");
    T.check("Esc puts the reading back, focus on the city", /50/.test(text(w, "weather")) && w.document.activeElement === card(w, "weather").querySelector(".wcitychg"));
  });

  await scenario("focus after a Remove", async () => {
    let order = { clock: {}, quicklinks: { links: [] }, battery: null };
    const w = await boot({ "/api/hub": () => hub(order), "/api/layout": () => { delete order.quicklinks; return { ok: true }; } });
    w.__run("setHubEditing(true)");
    const rm = card(w, "quicklinks").querySelector(".rm");
    rm.focus(); w.__click(rm); await w.__tick(); w.__flushTimers(3); await w.__tick();
    T.check("it lands on the card now in that place", w.document.activeElement === card(w, "battery").querySelector(".rm"), w.document.activeElement && w.document.activeElement.className);
  });

  T.done();
})();
