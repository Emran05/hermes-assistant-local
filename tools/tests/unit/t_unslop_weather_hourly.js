// Weather pop-out, next 24 hours (_wxHourly in expand.js): the chart and the
// text rows under it. Every hour's reading is printed as text, one column per
// hour, so the Hour / Temp / Precip % rows must list every hour IN ORDER and
// line up with each other; a precipitation chance outside 0..100 is clamped;
// the SVG's aria-label gives the true temperature range; an empty list gives
// the hint, not an empty chart. Runs the REAL expand.js (no copy).
"use strict";
const fs = require("fs");
const path = require("path");
const D = require("./_k14b_dom.js");
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
let fails = [], checks = 0;
function check(name, cond, detail) {
  checks++;
  console.log((cond ? "  ok   " : "  FAIL ") + name + (cond ? "" : " " + JSON.stringify(detail === undefined ? "" : detail)));
  if (!cond) fails.push(name);
}

const HTML = fs.readFileSync(path.join(REPO, "dashboard", "index.html"), "utf8");
const EXPAND = fs.readFileSync(path.join(REPO, "dashboard", "expand.js"), "utf8");

const env = D.makeEnv();
D.install(env, {
  fetch: async function () { return { status: 200, ok: true, json: async () => ({}) }; },
  EXPAND_RENDER: {}, ICONS: {}, toast: function () {}
});
const names = ["esc"];
// eslint-disable-next-line no-eval
(0, eval)(names.map((n) => D.extractFunction(HTML, n)).join("\n") +
  "\n;" + names.map((n) => "window." + n + "=" + n + ";").join(""));
// eslint-disable-next-line no-eval
(0, eval)(EXPAND);

check("_wxHourly is defined by expand.js", typeof _wxHourly === "function");

const decode = (s) => s.replace(/&#176;/g, "°").replace(/&amp;/g, "&").replace(/&lt;/g, "<")
  .replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");

// The text rows are the <span>s after the chart's wrapper; the first of each
// row is its label (Hour / Temp / Precip %), then one cell per hour.
function rows(html, n) {
  const at = html.indexOf("</svg></div>");
  const tail = at >= 0 ? html.slice(at) : "";
  const cells = [];
  tail.replace(/<span[^>]*>([\s\S]*?)<\/span>/g, (m, t) => { cells.push(decode(t)); return m; });
  const out = {};
  for (let r = 0; r < 3; r++) {
    const row = cells.slice(r * (n + 1), (r + 1) * (n + 1));
    out[row[0]] = row.slice(1);
  }
  out._count = cells.length;
  return out;
}

function hoursOf(n, mk) {
  const a = [];
  for (let i = 0; i < n; i++) a.push(mk(i));
  return a;
}
const clock = (i) => { const h = (9 + i) % 24; return (h % 12 || 12) + " " + (h < 12 ? "AM" : "PM"); };

[3, 24].forEach((n) => {
  console.log("\n== " + n + " hours ==");
  // temperatures out of order on purpose (min and max are not at the ends);
  // precipitation goes past 100 and below 0 on some hours
  const temps = hoursOf(n, (i) => 50 + ((i * 7) % 11) - (i === 1 ? 9 : 0));
  const pops = hoursOf(n, (i) => (i === 0 ? 140 : i === 2 ? -5 : (i * 13) % 100));
  const hours = hoursOf(n, (i) => ({ t: clock(i), temp: temps[i], pop: pops[i] }));
  const html = _wxHourly(hours);
  const R = rows(html, n);

  check(n + ": three text rows, each a label and one cell per hour", R._count === 3 * (n + 1), R._count);
  check(n + ": the rows are Hour, Temp, Precip %",
    Array.isArray(R["Hour"]) && Array.isArray(R["Temp"]) && Array.isArray(R["Precip %"]), Object.keys(R));
  check(n + ": the grid has one column per hour after the label column",
    html.indexOf("grid-template-columns:56px repeat(" + n + ",") >= 0);
  check(n + ": every hour is listed, in order",
    JSON.stringify(R["Hour"]) === JSON.stringify(hours.map((o) => o.t)), R["Hour"]);
  check(n + ": the temperatures follow the hours, in the same order",
    JSON.stringify(R["Temp"]) === JSON.stringify(temps.map((t) => t + "°")), R["Temp"]);
  const want = pops.map((p) => String(Math.max(0, Math.min(100, p))));
  check(n + ": the precipitation follows the hours, in the same order, clamped to 0..100",
    JSON.stringify(R["Precip %"]) === JSON.stringify(want), R["Precip %"]);
  check(n + ": a precipitation of 140 reads 100, never 140",
    R["Precip %"][0] === "100" && html.indexOf(">140<") < 0, R["Precip %"][0]);
  check(n + ": a precipitation below 0 reads 0", R["Precip %"][2] === "0", R["Precip %"][2]);
  check(n + ": the hover title of the clamped hour says 100%",
    decode(html).indexOf(hours[0].t + " · " + temps[0] + "° · 100% precipitation") >= 0);
  const lo = Math.min.apply(null, temps), hi = Math.max.apply(null, temps);
  const m = /aria-label="([^"]*)"/.exec(html);
  check(n + ": the chart's aria-label gives the true range",
    !!m && decode(m[1]) === "Next 24 hours: " + lo + "° to " + hi + "°", m && decode(m[1]));
  check(n + ": the range is not just the first and last hour",
    lo !== Math.min(temps[0], temps[n - 1]) || hi !== Math.max(temps[0], temps[n - 1]));
  check(n + ": no NaN or undefined anywhere",
    html.indexOf("NaN") < 0 && html.indexOf("undefined") < 0);
});

console.log("\n== empty ==");
["", null, undefined, []].forEach((v) => {
  const h = _wxHourly(v);
  check("empty (" + JSON.stringify(v) + ") gives the hint, no chart",
    h.indexOf("Hourly forecast unavailable") >= 0 && h.indexOf("<svg") < 0, h);
});

console.log("\nTESTS " + (checks - fails.length) + " passed " + fails.length + " failed");
process.exit(fails.length ? 1 : 0);
