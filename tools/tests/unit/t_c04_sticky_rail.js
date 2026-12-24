// C04 (docs/audits/2026-10-21-codebase-audit.md) — the Settings list and its
// search box used to slide behind the app's sticky bar once the page scrolled,
// so the search box could not be reached. The list is now part of the sidebar,
// which does not scroll with the page at all; what sticks is each page's first
// row (.pstrip), and it must not cover what the page is asked to jump to.
//
// The REAL index.html + aux_settings_shell.js + aux_glass.js run in the mini
// DOM (_a11y_dom.js); positions come from the mini cascade over the page's
// real stylesheets (the inline <style> and the one the settings shell
// injects) at each window width.
"use strict";
const { bootDashboard, computedValue, harness } = require("./_a11y_dom.js");
const T = harness();
// the page area is what the sidebar (72 or 240) and the deck's 16px sides leave
// of the window; the page's own rules ask about that
let SIDE = 72;
function v(w, el, prop, width) { const r = computedValue(w, el, prop, null, { width: width, page: width - SIDE - 32 }); return r ? r.value : "(unset)"; }
// "calc(var(--strip-h,40px) + 12px)" / "0" / "12px" as px, with :root's --strip-h
function px(w, expr, width, strip) {
  const h = strip || v(w, w.document.documentElement, "--strip-h", width);
  let s = String(expr).replace(/var\(--strip-h(?:,\s*[^)]+)?\)/g, h);
  s = s.replace(/^calc\((.*)\)$/, "$1").replace(/px/g, "");
  if (!/^[\d.\s+\-*/()]+$/.test(s)) return NaN;
  return Function("return (" + s + ")")();
}
const SIZES = [738, 900, 1000, 1120, 1180, 1440];

(async function main() {
  console.log("C04: nothing sticky covers the Settings list, or what the page jumps to");
  const w = await bootDashboard({ width: 1000, aux: ["aux_settings_shell.js", "aux_glass.js"] });
  const d = w.document, side = d.querySelector("body>header"), rail = d.getElementById("set-rail"), nav = d.getElementById("set-nav"),
    search = d.getElementById("set-search"), mind = d.getElementById("view-mind");
  T.check("the Settings list is in the sidebar, outside everything that scrolls with a page",
    !!rail && side.contains(rail) && !rail.closest(".stage") && !side.closest(".deck"));
  T.check("its search box is not inside the list's own scroller, so it is always on screen", rail.contains(search) && !nav.contains(search));

  [72, 240].forEach(function (S) { SIZES.forEach(function (W) {
    SIDE = S;
    const bad = [];
    for (let n = rail; n && n !== side; n = n.parentNode) if (/sticky|fixed/.test(v(w, n, "position", W))) bad.push(n.id || n.className);
    T.check(W + "px, " + S + " of sidebar: nothing in it sticks or floats over the rest", !bad.length, bad);
    T.check(W + "px, " + S + " of sidebar: a list longer than the window scrolls by itself", /auto|scroll/.test(v(w, nav, "overflow-y", W)) && px(w, v(w, nav, "min-height", W), W) === 0);
    const strips = Array.from(d.querySelectorAll("#view-mind .pstrip,#hubctl"));
    T.check(W + "px, " + S + " of sidebar: each page's first row sticks to its page's top", strips.length > 5 && strips.every(function (s) { return v(w, s, "position", W) === "sticky" && px(w, v(w, s, "top", W), W) === 0; }), strips.length);
    const h = px(w, "var(--strip-h)", W), p = px(w, v(w, mind, "scroll-padding-top", W), W);
    T.check(W + "px, " + S + " of sidebar: a Settings row that is jumped or tabbed to lands below that row (" + p + " > " + h + ")", h > 0 && p > h, v(w, mind, "scroll-padding-top", W));
    const b = d.createElement("button"); d.getElementById("wgrid").appendChild(b);
    const m = px(w, v(w, b, "scroll-margin-top", W), W);
    b.remove();
    T.check(W + "px, " + S + " of sidebar: ...and so does a Hub control (" + m + " > " + h + ")", m > h, m);
  }); });
  T.check("a taller first row moves both with it", px(w, v(w, mind, "scroll-padding-top", 1000), 1000, "56px") > 56 &&
    /var\(--strip-h/.test(v(w, mind, "scroll-padding-top", 1000)));
  T.check("nothing still waits for the old bar's height", !/--hdr-h/.test(Array.from(d.querySelectorAll("style")).map(function (s) { return s.textContent; }).join("")));

  T.check("no handler threw", w.__errors.length === 0, w.__errors.map(String));
  T.done();
})().catch(function (e) { console.log("FAIL crashed: " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
