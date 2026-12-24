// t_reaudit_pops.js — re-audit 2026-12-21, the pop-outs:
//   * a detail that did not arrive is ONE line with Retry: never "undefined°"
//     in Weather, an empty editable Scratchpad drawn from {}, "No stories yet",
//     "0 up 0 down" or an exception name (fail-hub-1, -4, -8, -10)
//   * a price that is not zero never reads 0.00 (extreme-content-2), and an
//     event's end time is not printed as "&ndash;" (extreme-content-1)
//   * the smaller ones beside them: the head and the Ask row clear a focused
//     row, one accent per pop-out, a full name behind a cut-off one
//
// Runs the REAL index.html + expand.js + aux_newsdesk.js in the mini DOM; no
// dashboard. Every /api/expand answer is a fixture in the server's shapes.
"use strict";
const { bootDashboard, harness, computedValue } = require("./_a11y_dom.js");
const T = harness();
const EXC = /[A-Za-z]+(Error|Exception)\b/;

const WX = { rich: true, city: "Springfield", current: { temp: 47, desc: "Clear", feels: 40, humidity: 24, wind: 13, wind_dir: "NW",
  uv: 0, pressure: 1013, cloud: 0, precip: 0, code: 0, is_day: true }, hours: [], days: [] };
function quote(o) {
  return Object.assign({ symbol: "AAPL", name: "Apple Inc.", price: 342.01, prev: 337.76, chg: 4.25, pct: 1.26,
    day_lo: 336.11, day_hi: 342.59, wk_lo: 243.42, wk_hi: 360.83, vol: 37800000, spark: [1, 2, 3] }, o || {});
}
const SHIB = { symbol: "SHIB-USD", name: "Shiba Inu", price: 0.0000123, prev: 0.0000118, chg: 0, pct: 4.2,
  day_lo: 0.0000117, day_hi: 0.0000126, wk_lo: 0.0000113, wk_hi: 0.0000333 };
const COIN = { id: "shiba-inu", symbol: "SHIB", name: "Shiba Inu", price: 0.0000123, pct1h: 0.1, pct24h: -3.2, pct7d: 1,
  mcap: 7100000000, vol: 90000000, lo24: 0.0000117, hi24: 0.0000126, spark: [1, 2, 3] };

(async function main() {
  const answers = {}, hits = [], posts = [];
  let hub = {}, status = 200;
  const w = await bootDashboard({
    before: function (win) { delete win.toast; },
    aux: ["expand.js", "aux_newsdesk.js"],
    routes: {
      "/api/expand": function (u) { const id = /id=([\w%]+)/.exec(u)[1]; hits.push(id);
        return status === 200 ? answers[id] : { __status: status, error: "HTTP " + status }; },
      "/api/settings": function (u, o) { posts.push(o && o.body); return { ok: true }; }
    }
  });
  const d = w.document;
  const text = () => d.querySelector("#wpop-sheet .w-body").textContent.replace(/\s+/g, " ").trim();
  const html = () => d.querySelector("#wpop-sheet .w-body").innerHTML;
  const q = (s) => d.querySelector("#wpop-sheet .w-body " + s);
  async function open(id, exp, tile) {
    answers[id] = exp;
    hub = { widgets: {} }; if (tile) hub.widgets[id] = { meta: w.__run("WIDGET_META")[id] || { title: id, icon: "spark", cat: "news" }, data: tile };
    w.__hubfix = hub; w.__run("lastHub=__hubfix");
    await w.openPop(id); await w.__tick();
  }
  async function step(name, fn) {
    console.log(name);
    try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
  }

  await step("Weather with no reading", async function () {
    await open("weather", { rich: true, error: "TimeoutError" });
    T.check("says it could not load, never 'undefined'", /^Could not load weather/.test(text()) && !/undefined|NaN/.test(html()), text());
    T.check("...no exception name", !EXC.test(text()), text());
    T.check("...with one Retry", d.querySelectorAll('#wpop-sheet [data-pop="retry"]').length === 1);
    const n = hits.length; answers.weather = WX; q('[data-pop="retry"]').click(); await w.__tick();
    T.check("...which asks again and draws the answer", hits.length === n + 1 && /47°/.test(text()) && !q(".popfail"), text());
    // the renderer itself, as openPop is not its only guard
    const box = d.createElement("div"), ER = w.__run("EXPAND_RENDER");
    [null, {}, { rich: true, error: "city not found" }, { rich: true, current: null }].forEach(function (bad) {
      ER.weather(box, bad);
      T.check("the renderer refuses " + JSON.stringify(bad), /Could not|City/.test(box.textContent) && !/undefined/.test(box.innerHTML), box.textContent);
    });
  });

  await step("Weather's city", async function () {
    const asked = [];
    w.prompt = function (m) { asked.push(m); return "Nowhere"; };
    const key = (el, k) => { const e = new w.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }); el.dispatchEvent(e); return e; };
    await open("weather", { rich: true, error: "city 'Xyzzy' not found" });
    T.check("a city that was not found offers Change city, not Retry", !!q('[data-pop="city"]') && !q('[data-pop="retry"]') && /^City 'Xyzzy' not found/.test(text()), text());
    await open("weather", WX);
    const b = q("#wx-city");
    T.check("the reading carries a Change city button", !!b && b.tagName === "BUTTON" && b.textContent === "Change city");
    b.focus(); b.click(); await w.__tick();
    T.check("...which opens the tile's own city field in the pop-out, never a prompt()", !!q(".wcity") && d.activeElement === q(".wcity") && asked.length === 0, asked);
    q("#wx-city").click(); await w.__tick();
    T.check("...once, however often it is pressed", d.querySelectorAll("#wpop-sheet .wcity").length === 1);
    key(q(".wcity"), "Escape"); await w.__tick();
    T.check("...Esc closes the field, not the pop-out, and saves nothing", !q(".wcity") && !d.getElementById("wpop").hidden && d.activeElement === q("#wx-city") && posts.length === 0, posts);
    q("#wx-city").click(); q(".wcity").value = "Springfield"; key(q(".wcity"), "Enter"); await w.__tick();
    T.check("...Enter saves the city and nothing else, and the pop-out is asked again", posts.length === 1 && posts[0] === '{"weather_city":"Springfield"}' && !q(".wcity") && !!q("#wx-city"), posts);
  });

  await step("a detail that failed", async function () {
    await open("notes", { rich: false, error: "OSError" });
    T.check("no empty, editable Scratchpad", !q("textarea") && /^Could not load scratchpad/.test(text()) && !EXC.test(text()), text());
    await open("tasks", { rich: false, error: "OperationalError" });
    T.check("a widget not on the Hub: the failure, not 'Nothing yet'", /^Could not load tasks/.test(text()) && !/Nothing yet/.test(text()), text());
    await open("folders", { rich: true, available: false, reason: "OSError" });
    T.check("available:false with a bare exception name is a failure too", /^Could not load folder access/.test(text()) && !EXC.test(text()), text());
    await open("tasks", { rich: false, error: "timed out" });
    T.check("one of the server's short causes is said", /^Could not load tasks \(timed out\)/.test(text()), text());
    status = 500; await open("tasks", {}); status = 200;
    T.check("an HTTP 500 is a failure", /^Could not load tasks/.test(text()), text());
    await open("crypto", { rich: false, error: "KeyError" }, { coins: [{ id: "bitcoin", symbol: "BTC", name: "Bitcoin", price: 45076, pct24h: -2.2 }] });
    T.check("on the Hub: the line, and what the tile already has under it", /^Could not load the details/.test(text()) && /45,076/.test(text()), text());
    await open("clock", { rich: false });
    T.check("{rich:false} alone is not a failure", !q(".popfail"), text());
  });

  await step("Every Lens and Trend Radar", async function () {
    const ER = w.__run("EXPAND_RENDER");
    for (const [id, data, empty] of [["framing", { rich: true, stories: [], error: "KeyError" }, /No cross-outlet stories/],
      ["trends", { rich: true, rising: [], error: "KeyError" }, /No trends yet/]]) {
      const box = d.createElement("div"); ER[id](box, data);
      T.check(id + ": a failure is not an empty result", /Could not load/.test(box.textContent) && !empty.test(box.textContent) && !EXC.test(box.textContent), box.textContent);
      const ok = Object.assign({}, data); delete ok.error; ER[id](box, ok);
      T.check(id + ": ...and an empty result still says so", empty.test(box.textContent), box.textContent);
    }
    await open("framing", { rich: true, stories: [], error: "KeyError" }, { stories: [] });
    T.check("the empty tile's sentence does not follow the failure", /^Could not load every lens ?Retry$/.test(text()), text());
  });

  await step("prices", async function () {
    const P = w.priceTxt;
    T.check("sub-cent prices keep two significant digits", P(0.0000123) === "0.000012" && P(0.00456) === "0.0046", [P(0.0000123), P(0.00456)]);
    T.check("ordinary prices keep cents; big ones separators", P(342.01) === "342.01" && P(0.5) === "0.50" && P(12345.6) === "12,345.60" && P(45076.4, 1000) === "45,076", [P(342.01), P(0.5), P(12345.6), P(45076.4, 1000)]);
    T.check("zero is 0.00, nothing is a dash", P(0) === "0.00" && P(null) === "\u2014" && P("x") === "\u2014", [P(0), P(null), P("x")]);
    await open("crypto", { rich: true, coins: [COIN] });
    T.check("Crypto pop-out: price and both range ends", /\$0\.000012/.test(text()) && /0\.000013/.test(text()) && !/\$0(\.0+)?(?!\.?\d)/.test(text()), text());
    await open("markets", { rich: true, indices: [quote({ symbol: "SPY" })], watchlist: [quote(SHIB)], tickers: ["SHIB-USD"], starred: [], state: "CLOSED" });
    T.check("Markets pop-out: price and all four range ends", (text().match(/0\.0000\d\d/g) || []).length === 5, text());
    T.check("...a change under a cent is its percent alone", /\+4\.20%/.test(text()) && !/0\.00 ·/.test(text()), text());
    T.check("...an ordinary quote still says both", /\+4\.25 · \+1\.26%/.test(text()), text());
  });

  await step("Markets breadth counts quotes that arrived", async function () {
    const bad = (s) => ({ symbol: s, error: "TimeoutError" });
    await open("markets", { rich: true, indices: [bad("SPY")], watchlist: [bad("AAPL")], tickers: ["AAPL"], starred: [] });
    T.check("none arrived: the failure and Retry, no '0 up 0 down'", /Could not load quotes/.test(text()) && !!q('[data-pop="retry"]') && !/Market breadth/.test(text()) && !EXC.test(text()), text());
    await open("markets", { rich: true, indices: [quote({ symbol: "SPY" })], watchlist: [quote(), bad("MSFT")], tickers: ["AAPL", "MSFT"], starred: [] });
    T.check("some arrived: says how many of how many", /2 of 3 quotes loaded/.test(text()) && /Market breadth/.test(text()) && !/3 symbols/.test(text()), text());
    await open("markets", { rich: true, indices: [quote({ symbol: "SPY" })], watchlist: [quote()], tickers: ["AAPL"], starred: [] });
    T.check("all arrived: the plain count", /2 symbols/.test(text()) && !/quotes loaded/.test(text()), text());
  });

  await step("names and times", async function () {
    const now = new Date(), key = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
    await open("today", { rich: true, available: true, days: [{ date: key, label: "Today", events: [{ title: "Standup", time: "9:00 AM", end: "9:30 AM" }] }] });
    T.check("an event's end follows a dash, not '&ndash;'", !/ndash/.test(text()) && /9:00 AM\u20139:30 AM ?Standup/.test(text()), text());
    const long = "A very long bookmark name that is cut off";
    await open("quicklinks", { rich: true, links: [{ label: long, url: "https://example.com/a", domain: "example.com" }], suggestions: [{ label: "Maps", url: "https://maps.example", domain: "maps.example" }] });
    T.check("a cut-off link name is whole in its title", q(".vk-ql").getAttribute("title") === long + " \u2014 example.com", q(".vk-ql").getAttribute("title"));
    const sg = q("button[data-sg]");
    T.check("a suggestion is a quiet button, still addable", !!sg && /Maps/.test(sg.textContent) && typeof sg.onclick === "function");
    await open("tasks", { rich: true, tasks: [{ id: "t1", text: "Water the plants", done: false, ts: 1 }], open: 1, done: 0, total: 1, stale: 1 });
    T.check("a task's delete button has its name", q(".tk-del").getAttribute("title") === "Delete" && !/opacity/.test(q(".tk-del").getAttribute("style")));
    T.check("...and an old task is not an error", !/--bad/.test(html()), html().match(/[^"]*--bad[^"]*/));
  });

  await step("the sheet", async function () {
    const css = (el, p) => (computedValue(w, el, p) || {}).value;
    const sheet = d.getElementById("wpop-sheet"), head = sheet.querySelector(".w-head");
    T.check("the head stays with its close button", css(head, "position") === "sticky" && !!head.querySelector("#pop-close"), css(head, "position"));
    T.check("a focused row stops short of the head and the Ask row", css(sheet.querySelector(".w-body button, .w-body a, .w-body input"), "scroll-margin") === "64px 0 88px", css(sheet, "scroll-margin"));
    T.check("...and focusing the head's or the Ask row's own control asks for no room", css(sheet, "scroll-padding") == null && css(sheet.querySelector("#pop-ask"), "scroll-margin") == null, css(sheet, "scroll-padding"));
    const bars = w.barRows([{ label: "a", val: 3, sub: "3" }, { label: "b", val: 1, sub: "1" }], 70, 58);
    T.check("a leading bar is ink, not the accent", !/--iris/.test(bars), bars);
  });

  T.done();
})().catch((e) => { console.log("FAIL threw " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
