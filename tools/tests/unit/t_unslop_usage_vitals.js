// Unslop review S4-05 + S4-06 — two pieces of new card logic that had no test.
//
// S4-05 (Claude usage): the compact card's 7-day bars carry a narrow weekday
// under each bar, counted back from the payload's `generated` timestamp (the
// last bar is the day the payload was built), never from the browser clock,
// so a payload built at 23:30 and painted after midnight is not labelled a
// day late. Without `generated` it falls back to the browser's day.
//
// S4-06 (Vitals): a tile whose figure misses its target gets a dot named
// "Over target" / "Well over target", and its caption names the statistic
// that was judged ("p95 … · p50 over target <1.5 s"). RAM has a limit, the
// one the dashboard acts on ("last sample over the 50 GB limit"). A tile within
// its target keeps its plain caption and no dot.
//
// Evals the REAL aux_claude_usage.js (in a vm context with a pinned clock)
// and the REAL aux_metrics.js (on _k14b_dom.js, fetch mocked, the t_b26
// boot path) — no dashboard, no model.
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const D = require("./_k14b_dom.js");
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const src = (f) => fs.readFileSync(path.join(REPO, "dashboard", f), "utf8");

let fails = [], checks = 0;
function check(name, cond, detail) {
  checks++;
  console.log((cond ? "  ok   " : "  FAIL ") + name + (cond ? "" : " " + JSON.stringify(detail === undefined ? "" : detail)));
  if (!cond) fails.push(name);
}

// ---------------------------------------------------------------- S4-05
// the narrow weekday of an explicit local calendar day, in the same default
// locale the module uses — independent of the module's counting
const narrow = (y, m, d) => new Date(y, m, d).toLocaleDateString([], { weekday: "narrow" });
const week = (y, m, lastDay) => { const o = []; for (let k = 6; k >= 0; k--) o.push(narrow(y, m, lastDay - k)); return o; };

function usageLabels(data, browserNowMs) {
  const RealDate = Date;
  class PinnedDate extends RealDate {
    constructor(...a) { if (a.length === 0) super(browserNowMs); else super(...a); }
    static now() { return browserNowMs; }
  }
  const ctx = { RENDER: {}, EXPAND_RENDER: {}, WICONS: {}, Date: PinnedDate, Math, JSON, Number, String,
    isFinite, Array, Object, console };
  vm.createContext(ctx);
  vm.runInContext(src("aux_claude_usage.js"), ctx, { filename: "aux_claude_usage.js" });
  const body = { innerHTML: "" }, slot = { textContent: "" };
  ctx.RENDER.claude_usage(body, data, slot);
  const h = body.innerHTML;
  const i = h.indexOf('class="cu-spark"');
  const spark = i < 0 ? "" : h.slice(i);
  const labs = [], cols = [];
  const re = /<span style="flex:1;min-width:0;text-align:center;color:([^"]*)">([^<]*)<\/span>/g;
  let m;
  while ((m = re.exec(spark))) { cols.push(m[1]); labs.push(m[2]); }
  const bars = (spark.match(/<div style="flex:1;min-width:0;height:/g) || []).length;
  return { labs, cols, bars };
}

function s405() {
  console.log("S4-05: Claude usage weekday labels");
  const spark = [1, 2, 3, 4, 5, 6, 7];
  const base = { available: true, window: { active: false, total: 10, cost: 0 }, today: { total: 7, cost: 0 },
    spark, day_peak: 7, week_total: 28, block_hours: 5 };
  // Wednesday 16 Dec 2026, 23:30 local; the browser paints at 00:30 Thursday
  const genWed = new Date(2026, 11, 16, 23, 30).getTime() / 1000;
  const thu0030 = new Date(2026, 11, 17, 0, 30).getTime();
  check("fixture: 16 Dec 2026 is a Wednesday", new Date(2026, 11, 16).getDay() === 3);
  const a = usageLabels(Object.assign({ generated: genWed }, base), thu0030);
  check("one label per bar", a.labs.length === 7 && a.bars === 7, a);
  check("the last label is the day the payload was built (Wednesday), not the browser's Thursday",
    a.labs[6] === narrow(2026, 11, 16), a.labs);
  check("the first label is six days earlier (Thursday 10 Dec)", a.labs[0] === narrow(2026, 11, 10), a.labs);
  check("the seven labels run Thu..Wed in order", JSON.stringify(a.labs) === JSON.stringify(week(2026, 11, 16)),
    { got: a.labs, want: week(2026, 11, 16) });
  check("only the last (today's) label is in ink, the rest faint",
    a.cols[6] === "var(--ink)" && a.cols.slice(0, 6).every((c) => c === "var(--faint)"), a.cols);
  check("the Wednesday and Thursday windows differ (the test can tell a day's slip)",
    JSON.stringify(week(2026, 11, 16)) !== JSON.stringify(week(2026, 11, 17)));

  // a payload built just after midnight belongs to the new day
  const genThu = new Date(2026, 11, 17, 0, 5).getTime() / 1000;
  const b = usageLabels(Object.assign({ generated: genThu }, base), new Date(2026, 11, 17, 0, 10).getTime());
  check("a payload built at 00:05 Thursday ends on Thursday",
    JSON.stringify(b.labs) === JSON.stringify(week(2026, 11, 17)), b.labs);

  // across a month boundary: built 2 Jan 2027 23:59, painted 3 Jan
  const genJan = new Date(2027, 0, 2, 23, 59).getTime() / 1000;
  const c = usageLabels(Object.assign({ generated: genJan }, base), new Date(2027, 0, 3, 0, 1).getTime());
  check("counting back crosses the month and year (27 Dec .. 2 Jan)",
    JSON.stringify(c.labs) === JSON.stringify(week(2027, 0, 2)), c.labs);

  // no `generated`: the browser's own day is the last bar
  const d = usageLabels(Object.assign({}, base), thu0030);
  check("without `generated` the last label is the browser's day (Thursday)",
    JSON.stringify(d.labs) === JSON.stringify(week(2026, 11, 17)), d.labs);
  const e = usageLabels(Object.assign({ generated: "bad" }, base), thu0030);
  check("a non-numeric `generated` falls back to the browser's day too",
    JSON.stringify(e.labs) === JSON.stringify(week(2026, 11, 17)), e.labs);
}

// ---------------------------------------------------------------- S4-06
function reset() {
  ["mindExtras", "esc", "animate", "REDUCE", "loadConsole"].forEach(function (k) { try { delete global[k]; } catch (e) {} });
}
const flush = () => new Promise((r) => setImmediate(r));
async function settle(n) { for (let i = 0; i < (n || 30); i++) await flush(); }

async function vitals(METRICS) {
  reset();
  const env = D.makeEnv();
  D.install(env, {
    fetch: async function (url) {
      const u = String(url).split("?")[0];
      return { status: 200, ok: true, json: async () => (u === "/api/metrics" ? METRICS : {}) };
    }
  });
  window.mindExtras = async function () {};
  env.document.body.innerHTML = '<div class="view" id="view-mind"><div id="set-shell"><main id="set-panels">' +
    '<section class="set-panel" id="sec-insights"><header class="set-head"></header><div class="set-body">' +
    '<div class="set-empty"></div><div data-legacy-slot></div></div></section></main></div></div>';
  // eslint-disable-next-line no-eval
  (0, eval)(src("aux_metrics.js"));
  await window.mindExtras();
  await settle();
  const card = document.getElementById("vitals-card");
  const out = {};
  (card ? card.querySelectorAll(".vt-tile") : []).forEach(function (t) {
    const lbl = t.querySelector(".vt-lbl"), dot = t.querySelector(".vt-dot");
    const name = (lbl ? lbl.textContent : "").replace(/\s+/g, " ").trim();
    out[name] = {
      cap: (t.querySelector(".vt-tsub") || { textContent: "" }).textContent,
      dot: dot ? dot.getAttribute("class") : null,
      aria: dot ? dot.getAttribute("aria-label") : null,
      role: dot ? dot.getAttribute("role") : null,
      title: dot ? dot.getAttribute("title") : null,
    };
  });
  return out;
}

async function s406() {
  console.log("S4-06: Vitals over-target captions and dots");
  // TTFT p50 2000ms (target 1500, ≤2250 = over), Hub p95 250ms (target 100,
  // >150 = well over), RAM last 26 GB (a 27B loaded, limit 50 GB: within)
  const A = await vitals({ ok: true,
    turns: { n: 3, ttft_ms: { p50: 2000, p95: 2600 }, turn_ms: { p50: 4000, p95: 9000 } },
    hub_api: { p50: 20, p95: 250 }, ram: { last: { gb: 26, state: "idle" }, idle_gb_p95: 26, limit_gb: 50, restart_gb: 56 },
    model: {}, approvals: {}, undo: {}, targets: {} });
  const ttft = A["TTFT p50"], hub = A["Hub API p95"], ram = A["RAM last"];
  check("the tiles rendered", !!ttft && !!hub && !!ram, Object.keys(A));
  if (!ttft || !hub || !ram) return;
  check("TTFT over target: the caption names the judged p50",
    /^p95 \S+ m?s · p50 over target <1\.5 s$/.test(ttft.cap), ttft.cap);
  check("TTFT over target: a warn dot named 'Over target'",
    /\bvt-dot\b/.test(ttft.dot || "") && /\bwarn\b/.test(ttft.dot || "") &&
    ttft.aria === "Over target" && ttft.title === "Over target" && ttft.role === "img", ttft);
  check("Hub well over target: the caption names the judged p95",
    /^p50 \S+ m?s · p95 over target <100 ms$/.test(hub.cap), hub.cap);
  check("Hub well over target: a bad dot named 'Well over target'",
    /\bbad\b/.test(hub.dot || "") && hub.aria === "Well over target" && hub.title === "Well over target", hub);
  check("RAM within the limit: no dot", ram.dot === null, ram);
  check("RAM within the limit: the plain caption, no verdict",
    !/over/.test(ram.cap) && /· limit 50 GB$/.test(ram.cap), ram.cap);
  check("a tile with no target (Turn) carries no dot and no verdict",
    !!A["Turn p50"] && A["Turn p50"].dot === null && !/over target/.test(A["Turn p50"].cap), A["Turn p50"]);

  // RAM over the limit (52 GB > 50 GB, ≤ 56 GB): the subject is "last sample";
  // TTFT within target keeps its plain caption
  const B = await vitals({ ok: true,
    turns: { n: 3, ttft_ms: { p50: 900, p95: 1400 }, turn_ms: { p50: 4000, p95: 9000 } },
    hub_api: { p50: 4, p95: 20 }, ram: { last: { gb: 52, state: "idle" }, idle_gb_p95: 52, limit_gb: 50, restart_gb: 56 },
    model: {}, approvals: {}, undo: {}, targets: {} });
  const ram2 = B["RAM last"], ttft2 = B["TTFT p50"], hub2 = B["Hub API p95"];
  check("RAM over the limit: the caption says 'last sample over the 50 GB limit'",
    !!ram2 && /· last sample over the 50 GB limit$/.test(ram2.cap) && !/\blast over/.test(ram2.cap), ram2 && ram2.cap);
  check("RAM over the limit: a warn dot named 'Over limit'",
    !!ram2 && /\bwarn\b/.test(ram2.dot || "") && ram2.aria === "Over limit", ram2);
  check("TTFT within target: plain caption, no dot",
    !!ttft2 && ttft2.dot === null && /^p95 \S+ m?s · target <1\.5 s$/.test(ttft2.cap), ttft2);
  check("Hub within target: plain caption, no dot",
    !!hub2 && hub2.dot === null && /^p50 \S+ m?s · target <100 ms$/.test(hub2.cap), hub2);
}

(async function main() {
  s405();
  await s406();
  console.log("\nTESTS " + (checks - fails.length) + " passed " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(function (e) {
  console.log("  FAIL crashed " + (e && e.stack || e));
  console.log("\nTESTS " + (checks - fails.length) + " passed " + (fails.length + 1) + " failed");
  process.exit(1);
});
