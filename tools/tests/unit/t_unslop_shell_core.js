// t_unslop_shell_core.js — unslop pass (2026-12-21), the shell's shared
// figures and signals that had no test:
//   * the header state bead (#p-model) and its words: 'pdot on' / 'pdot off'
//     awake, 'pdot paused' + "Paused", 'pdot idle' + "Asleep"
//   * Crypto tile prices by size: a non-zero price never prints "$0.00"
//     (review S4-04)
//   * Markets tile: freshness only from the payload's own market state (never
//     "live"/"at close" from a field the payload does not carry), and every
//     line in the one neutral ink: no accent and no status hue, on a moving or
//     a flat day (the direction is on the % text; homogeneity ruling)
//   * the composer's focus ring: on while its field has the keyboard, gone after
//   * the Settings sessions chart: sparkTop's y-axis top, sparkDay's x labels
//     and the empty note (review S4-07)
//
// Runs the REAL index.html in the mini DOM (_a11y_dom.js); no dashboard.
"use strict";
const { bootDashboard, computedValue, DEFAULT_MODELS, harness } = require("./_a11y_dom.js");
const T = harness();

async function scenario(name, fn) {
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}
function el(d) { return d.createElement("div"); }

(async function main() {
  console.log("unslop: shell core figures and signals");
  const w = await bootDashboard();
  const d = w.document, $ = (id) => d.getElementById(id);
  await w.__tick();

  await scenario("header state bead", async function () {
    const pill = () => [$("p-model").className, $("p-model-t").textContent];
    const set = (paused, idle) => w.__run("agentPaused=" + paused + ";agentIdle=" + idle + ";modelLoading=false;agentBusy=false;");
    set(false, false); w.__run("setModel(true,'Primary 27B')");
    T.check("awake: 'pdot on' and the model's name", JSON.stringify(pill()) === JSON.stringify(["pdot on", "Primary 27B"]), pill());
    w.__run("setModel(false,'offline')");
    T.check("unreachable: 'pdot off'", pill()[0] === "pdot off", pill());
    set(true, false); w.__run("setModel(true,'Primary 27B')");
    const pausedPill = pill();
    T.check("paused: 'pdot paused' and 'Paused'", JSON.stringify(pausedPill) === JSON.stringify(["pdot paused", "Paused"]), pausedPill);
    set(false, true); w.__run("setModel(true,'Primary 27B')");
    T.check("asleep: 'pdot idle' and 'Asleep'", JSON.stringify(pill()) === JSON.stringify(["pdot idle", "Asleep"]), pill());
    T.check("paused and asleep never share a bead or a word", pausedPill[0] !== pill()[0] && pausedPill[1] !== pill()[1]);
    // loadModels drives the same words from /api/models
    w.__routes["/api/models"] = Object.assign(JSON.parse(JSON.stringify(DEFAULT_MODELS)), { idle_suspended: true });
    set(false, false); await w.__run("loadModels()"); await w.__tick();
    T.check("loadModels, idle_suspended: 'pdot idle' / 'Asleep'", JSON.stringify(pill()) === JSON.stringify(["pdot idle", "Asleep"]), pill());
    w.__routes["/api/models"] = Object.assign(JSON.parse(JSON.stringify(DEFAULT_MODELS)), { paused: true });
    await w.__run("loadModels()"); await w.__tick();
    T.check("loadModels, paused: 'pdot paused' / 'Paused'", JSON.stringify(pill()) === JSON.stringify(["pdot paused", "Paused"]), pill());
    await w.__run("renderChatSide()"); await w.__tick();
    T.check("the sidebar says it once: no second bead beside the model row's", d.querySelectorAll("#side>:not(.side-foot) .pdot").length === 0);
    w.__routes["/api/models"] = JSON.parse(JSON.stringify(DEFAULT_MODELS));
    set(false, false); await w.__run("loadModels()"); await w.__tick();
  });

  await scenario("crypto prices by size", async function () {
    const b = el(d);
    const coins = [97123.4, 1234.5, 1.5, 0.5, 0.0123456, 0.0000123, 0.0000004, 0].map((p, i) => ({ id: "c" + i, price: p, pct: 0 }));
    w.__run("RENDER").crypto(b, { coins: coins });
    const px = [...b.querySelectorAll(".quoterow .px")].map((x) => x.textContent);
    const want = ["$97,123", "$1,235", "$1.50", "$0.50", "$0.012346", "$0.000012", "$0.0000004", "$0.00"];
    T.check("each price in its size's format", JSON.stringify(px) === JSON.stringify(want), px);
    T.check("a non-zero price never prints as $0.00",
      px.slice(0, 7).every((t) => t !== "$0.00" && /[1-9]/.test(t)), px);
    const b2 = el(d); w.__run("RENDER").crypto(b2, { coins: [{ id: "x", price: null, pct: null }] });
    T.check("a missing price is a dash", b2.querySelector(".px").textContent === "$—");
  });

  await scenario("markets tile", async function () {
    const now = Math.floor(Date.now() / 1000);
    const quotes = [
      { symbol: "AAA", price: 10, pct: 0.4, spark: [1, 2, 3] },
      { symbol: "BBB", price: 20, pct: -2.1, spark: [3, 2, 1] },
      { symbol: "CCC", price: 30, pct: 5.0 },                   // biggest move but no spark
      { symbol: "DDD", price: 40, pct: 1.2, spark: [1, 1, 2] }];
    const meta = (payload) => { const b = el(d), m = el(d); w.__run("RENDER").markets(b, payload, m); return [b, m.textContent]; };
    // the live /api/hub payload carries {quotes, asof} and no state: it may not claim live or closed
    let [b, lab] = meta({ quotes: quotes.map((q) => Object.assign({ state: "REGULAR" }, q)), asof: now });
    T.check("no payload state: neither 'live' nor 'at close' (a quote's own state is not the payload's)",
      /^as of /.test(lab) && !/live|close/.test(lab), lab);
    T.check("REGULAR -> live", meta({ quotes: quotes, asof: now, state: "REGULAR" })[1] === "live");
    T.check("PRE -> pre-market with a 12-hour time", /^pre-market · \d{1,2}:\d{2}\s?[AP]M$/.test(meta({ quotes: quotes, asof: now, state: "PRE" })[1]));
    T.check("POST -> after hours", /^after hours · /.test(meta({ quotes: quotes, asof: now, state: "POST" })[1]));
    T.check("CLOSED -> at close with the date", /^at close · [A-Z][a-z]{2} \d{1,2}$/.test(meta({ quotes: quotes, asof: now - 86400 * 3, state: "CLOSED" })[1]));
    T.check("no asof -> the plain label", meta({ quotes: quotes })[1] === "stocks");
    // no accent at rest (homogeneity ruling): every line is the same neutral
    // spark, never --iris and never a status hue; the direction is on the % text
    const NEUTRAL = "color-mix(in srgb,var(--ink) 55%,transparent)";
    const rows = [...b.querySelectorAll(".quoterow")];
    const strokes = rows.map((r) => { const p = r.querySelector("[stroke]"); return p ? p.getAttribute("stroke") : null; });
    T.check("every row with a line draws it in the one neutral ink (rows without a spark draw none)",
      strokes[0] === NEUTRAL && strokes[1] === NEUTRAL && strokes[2] === null && strokes[3] === NEUTRAL, strokes);
    T.check("no line carries an accent or a status hue",
      !b.querySelector('[stroke*="--iris"],[stroke*="--ok"],[stroke*="--bad"],[stroke*="--faint"]'));
    const pcs = rows.map((r) => r.querySelector(".pc").className);
    T.check("the direction lives on the signed % text (up / down classes)",
      /\bup\b/.test(pcs[0]) && /\bdown\b/.test(pcs[1]) && /\bup\b/.test(pcs[2]) && /\bup\b/.test(pcs[3]), pcs);
    [b] = meta({ quotes: quotes.map((q) => Object.assign({}, q, { pct: 0 })), asof: now });
    const flat = [...b.querySelectorAll(".quoterow [stroke]")].map((p) => p.getAttribute("stroke"));
    T.check("a flat day draws no accent line either: the same neutral ink", flat.length === 3 && flat.every((s) => s === NEUTRAL), flat);
  });

  await scenario("composer focus", async function () {
    const inp = $("input"), comp = inp.closest(".composer");
    const val = (n, p) => { const r = computedValue(w, n, p); return r ? r.value : ""; };
    const ringed = () => [inp, comp].filter((n) => /var\(--iris\)/.test(val(n, "outline"))).length;
    const lit = () => /var\(--iris\)/.test(val(comp, "border-color")) || /var\(--iris\)/.test(val(comp, "box-shadow"));
    inp.focus();
    T.check("the composer has a stronger neutral edge while its field has the keyboard: no accent ring, no halo",
      d.activeElement === inp && ringed() === 0 && !lit() && val(comp, "border-color") === "var(--muted)" && !/\S/.test(val(comp, "box-shadow").replace("none", "")),
      { field: val(inp, "outline"), box: val(comp, "outline"), edge: val(comp, "border-color"), halo: val(comp, "box-shadow") });
    inp.blur();
    T.check("...and only then: no ring on the field or the box, no accent edge or halo",
      d.activeElement !== inp && ringed() === 0 && !lit(),
      { field: val(inp, "outline"), box: val(comp, "outline"), edge: val(comp, "border-color"), halo: val(comp, "box-shadow") });
  });

  await scenario("sessions chart axes", async function () {
    const top = (v) => w.__run("sparkTop(" + v + ")");
    T.check("sparkTop: 0 -> 4, 4 -> 4, 5 -> 5, 6 -> 10, 130 -> 200, 1000 -> 1000",
      [top(0), top(4), top(5), top(6), top(130), top(1000)].join(",") === "4,4,5,10,200,1000",
      [top(0), top(4), top(5), top(6), top(130), top(1000)]);
    T.check("sparkDay(0) is 'Today'", w.__run("sparkDay(0)") === "Today");
    const ago = new Date(); ago.setDate(ago.getDate() - 13);
    const lab13 = ago.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    T.check("sparkDay(13) is that day's date", w.__run("sparkDay(13)") === lab13, w.__run("sparkDay(13)"));
    const days = []; for (let i = 13; i >= 0; i--) days.push({ d: i, n: i === 3 ? 7 : 1 });
    w.__drawDays = days;
    w.__run("drawSpark({insights:{by_day:window.__drawDays}})");
    const x = [...$("spark-x").children].map((s) => s.textContent), y = [...$("spark-y").children].map((s) => s.textContent);
    const mid = new Date(); mid.setDate(mid.getDate() - 7);
    T.check("x labels: first, middle and last day", JSON.stringify(x) === JSON.stringify([lab13, mid.toLocaleDateString("en-US", { month: "short", day: "numeric" }), "Today"]), x);
    T.check("y top is sparkTop(max) and at least the max, then 0", y[0] === "10" && +y[0] >= 7 && y[1] === "0", y);
    T.check("a series with sessions keeps the empty note hidden", $("spark-empty").hidden === true);
    w.__drawDays = days.map((r) => ({ d: r.d, n: 0 }));
    w.__run("drawSpark({insights:{by_day:window.__drawDays}})");
    T.check("an all-zero series shows the empty note", $("spark-empty").hidden === false &&
      $("spark-empty").textContent === "No new sessions in the last 14 days", $("spark-empty").textContent);
    T.check("an all-zero series still draws a 4-high axis", $("spark-y").children[0].textContent === "4");
  });

  T.check("no page errors", w.__errors.length === 0, w.__errors.map(String).slice(0, 3));
  T.done();
})().catch((e) => { console.log("FAIL threw " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
