// Reaudit 2026-12-21, key "foundation" — the shared control rules of
// dashboard/index.html, judged on the REAL page and module stylesheets.
//
//   geometry-0 / keyboard-a11y-0 / r2-8 (major): the app header's own rules
//     were written on the bare `header` element, so every Settings panel's
//     <header class="set-head"> became a second sticky app header at
//     <=1120px: it covered the model pill, the gear and the tabs, and took
//     their clicks and Tab stops. The app's <header> is the sidebar now; its
//     rules must still reach nothing else.
//   colour-0: disabled buttons faded (.4/.45/.5/.55 over their own colours,
//     down to 1.6:1). One look now, drawn with colours, for every module.
//   elements-3 / code-cards-4 / webkit-0: a module's `background:` shorthand
//     wiped the select caret, so a select read as a text field.
//   colour-4 / colour-8 / colour-10 / webkit-7 / geometry-8 / keyboard-a11y-1.
"use strict";
const fs = require("fs"), path = require("path");
const { bootDashboard, computedValue, harness } = require("./_a11y_dom.js");
const T = harness("reaudit foundation");
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const DASH = path.join(REPO, "dashboard");
const read = (f) => fs.readFileSync(path.join(DASH, f), "utf8");
const AUX = fs.readdirSync(DASH).filter((f) => /^aux_.*\.js$/.test(f));

function v(w, el, prop, env, pseudo) { const r = computedValue(w, el, prop, pseudo || null, env || { width: 1440 }); return r ? r.value : "(unset)"; }
// the declaration that wins, and whether it is !important (the mini cascade
// does not expand a `background`/`padding` shorthand: an !important longhand
// is what beats every normal shorthand, whatever its selector)
function winsImportant(w, el, prop) {
  const r = computedValue(w, el, prop, null, { width: 1440 });
  return !!r && !!r.rule && r.rule.decls.some((d) => d.prop === prop && d.important);
}

(async function main() {
  const w = await bootDashboard({
    width: 1000, aux: ["aux_settings_shell.js", "aux_glass.js"],
    before: function (w0) { w0.document.querySelector("header").__rect = { left: 0, top: 0, width: 1000, height: 48 }; }
  });
  const d = w.document;
  d.getElementById("view-mind").removeAttribute("hidden");   // a hidden view takes no focus
  const add = (html) => { const h = d.createElement("div"); h.innerHTML = html; d.getElementById("view-mind").appendChild(h); return h.firstElementChild; };

  // ---- the app header's rules reach only the app header -------------------
  const app = d.querySelector("body>header"), heads = d.querySelectorAll(".set-head");
  T.check("the app header (the sidebar) is there, and so are the Settings panel heads", !!app && heads.length >= 10, heads.length);
  T.check("a panel head is not a <header> element", Array.from(heads).every((h) => h.tagName === "DIV"), heads[0] && heads[0].tagName);
  const nested = add('<header class="set-head"><h2>x</h2></header>');   // and if one ever is again
  [900, 1000, 1120].forEach(function (W) {
    const env = { width: W, page: W - 240 - 32 };      // what the open sidebar leaves the page
    T.check(W + "px: the app header is the window's full height beside the page, above it, and never scrolls away",
      v(w, app, "height", env) === "100vh" && v(w, app, "position", env) === "fixed" && v(w, app, "top", env) === "0" && v(w, app, "left", env) === "0" && v(w, app, "width", env) === "240px" &&
      v(w, app, "z-index", env) === "30" && v(w, d.body, "padding-left", env) === "var(--side-w)" && v(w, d.body, "height", env) === "100vh",
      ["height", "position", "width", "z-index"].map((p) => v(w, app, p, env)));
    [heads[0], heads[heads.length - 1], nested].forEach(function (h, i) {
      // a section's own strip may stick inside its panel, under the sidebar
      const z = v(w, h, "z-index", env);
      T.check(W + "px: panel head " + i + " never stands over the sidebar", h === nested ? z === "(unset)" && v(w, h, "position", env) !== "sticky" : z === "(unset)" || +z < 30, z);
    });
  });
  T.check("a nested header takes none of the sidebar's box (size, border, fill, no text selection)",
    ["position", "width", "height", "border-right", "background", "user-select", "-webkit-user-select"].every((p) => v(w, nested, p) === "(unset)"),
    ["position", "width", "height", "border-right", "background", "user-select"].map((p) => p + ":" + v(w, nested, p)));
  T.check("...nor its ::before plate", v(w, nested, "content", null, "::before") === "(unset)");

  // ---- disabled ------------------------------------------------------------
  // every module's own button rules, injected AFTER the base sheet and with
  // its id scope, are in play: a synthetic one stands for the worst case
  const st = d.createElement("style");
  st.textContent = "#modx .b{background:var(--iris);color:var(--iris-ink);border-color:var(--iris)}" +
    "#modx .q{background:var(--field);color:var(--ink)}#modx select.s{background:var(--field);padding:4px 12px}" +
    "#modx input.f{background:var(--field);border:1px solid var(--field-edge)}";
  d.head.appendChild(st);
  const box = add('<div id="modx"><button class="b primary" disabled>P</button><button class="b gh-go" disabled>G</button>' +
    '<button class="q" disabled>D</button><button class="ghost" disabled>H</button><button class="fy-react" disabled>R</button>' +
    '<button role="switch" aria-checked="true" class="q" disabled></button><button role="switch" aria-disabled="true"></button>' +
    '<select class="s"><option>a</option></select><input class="f" placeholder="x"><input type="radio"><input type="checkbox">' +
    '<input type="checkbox" class="sw"><div role="button" tabindex="0" class="rb">x</div></div>');
  const btn = box.querySelectorAll("button");
  [0, 1, 2, 3].forEach(function (i) {
    T.check("disabled ." + (btn[i].className || "default") + ": --faint words, never faded, arrow cursor",
      v(w, btn[i], "color") === "var(--faint)" && v(w, btn[i], "opacity") === "1" && v(w, btn[i], "cursor") === "default",
      [v(w, btn[i], "color"), v(w, btn[i], "opacity")]);
  });
  T.check("disabled fills: primary --chip, default --field, ghost none",
    v(w, btn[0], "background") === "var(--chip)" && v(w, btn[1], "background") === "var(--chip)" &&
    v(w, btn[2], "background") === "var(--field)" && v(w, btn[3], "background") === "transparent",
    [0, 1, 2, 3].map((i) => v(w, btn[i], "background")));
  T.check("the 'reaction you gave' button is not drawn as disabled", v(w, btn[4], "color") !== "var(--faint)");
  T.check("a disabled or busy switch keeps its own track and steps back to .5",
    v(w, btn[5], "background") === "var(--field)" && v(w, btn[5], "opacity") === ".5" && v(w, btn[6], "opacity") === ".5",
    [v(w, btn[5], "background"), v(w, btn[5], "opacity"), v(w, btn[6], "opacity")]);
  // no module fades its own disabled button again. Quick Ask is its own
  // document (index.html's sheet does not reach it) and keeps its own copy.
  AUX.filter((f) => f !== "aux_quickask.js").forEach(function (f) {
    const hit = read(f).split("\n").filter((l) => /(:disabled|\[disabled\])[^{]*\{[^}]*opacity:0?\.\d/.test(l) &&
      !/input:disabled\+/.test(l));
    if (hit.length) T.check(f + " leaves the disabled look to the base rule", false, hit[0].trim().slice(0, 140));
  });
  T.check("the module scan ran over the aux modules", AUX.length > 25, AUX.length);
  T.check("no script tints a native check of its own", AUX.concat("expand.js", "index.html").every((f) => !/accent-color:/.test(read(f))),
    AUX.concat("expand.js", "index.html").filter((f) => /accent-color:/.test(read(f))));

  // ---- select --------------------------------------------------------------
  const sel = box.querySelector("select");
  T.check("a select keeps the caret and its room under a module's background/padding shorthand",
    v(w, sel, "background-image") === "var(--caret)" && winsImportant(w, sel, "background-image") &&
    v(w, sel, "background-repeat") === "no-repeat" && winsImportant(w, sel, "background-repeat") &&
    winsImportant(w, sel, "background-position") && winsImportant(w, sel, "background-size") &&
    v(w, sel, "padding-right") === "32px" && winsImportant(w, sel, "padding-right"));
  T.check("...and no platform chrome", v(w, sel, "appearance") === "none");
  AUX.filter((f) => f !== "aux_quickask.js" && f !== "aux_clip.js").forEach(function (f) {
    if (/background-image:var\(--caret\)/.test(read(f))) T.check(f + " draws no second caret", false);
  });

  // ---- native checks, the drawn switch -------------------------------------
  const inputs = box.querySelectorAll("input"), field = inputs[0], radio = inputs[1], check = inputs[2], sw = inputs[3];
  [radio, check].forEach(function (el) {
    T.check("a " + el.type + " is 16px and drawn by the page, with an edge that is read on any ground",
      v(w, el, "width") === "16px" && v(w, el, "height") === "16px" && v(w, el, "min-height") === "0" && v(w, el, "appearance") === "none" &&
      v(w, el, "border") === "1.5px solid var(--muted)" && v(w, el, "content", null, "::before") === "(unset)",
      ["width", "height", "min-height", "appearance", "border"].map((p) => v(w, el, p)));
    // with accent-color WebKit puts a white tick on the dark theme's light accent
    el.checked = true;
    T.check("...set: the accent, and a mark in the ink that goes on it",
      v(w, el, "background") === "var(--iris)" && v(w, el, "border-color") === "var(--iris)" &&
      v(w, el, "content", null, "::before") === '""' && v(w, el, "background", null, "::before") === "var(--iris-ink)",
      ["background", "border-color"].map((p) => v(w, el, p)).concat(v(w, el, "background", null, "::before")));
    el.checked = false; el.setAttribute("disabled", "");
    T.check("...and one that cannot be set steps back", v(w, el, "opacity") === ".5", v(w, el, "opacity"));
    el.removeAttribute("disabled");
  });
  T.check("input.sw is the 38x22 switch with the 16px travel",
    v(w, sw, "width") === "38px" && v(w, sw, "height") === "22px" && v(w, sw, "appearance") === "none" &&
    v(w, sw, "width", null, "::before") === "18px");
  sw.checked = true; sw.setAttribute("checked", "");
  T.check("...on: accent track, contrasting knob",
    v(w, sw, "background") === "var(--iris)" &&
    v(w, sw, "background", { width: 1440, dark: true }, "::before") === "var(--iris-ink)" &&
    v(w, sw, "transform", null, "::before") === "translateX(16px)",
    [v(w, sw, "background"), v(w, sw, "background", { width: 1440, dark: true }, "::before")]);

  // ---- focus and placeholder -----------------------------------------------
  const rb = box.querySelector(".rb"); rb.focus();
  T.check("anything focusable gets the accent ring, not the browser's", v(w, rb, "outline") === "2px solid var(--iris)" && v(w, rb, "outline-offset") === "2px",
    v(w, rb, "outline"));
  field.focus();
  T.check("a focused field: accent border over an id-scoped resting border, halo, ring",
    v(w, field, "border-color") === "var(--iris)" && /0 0 0 3px/.test(v(w, field, "box-shadow")) && v(w, field, "outline") === "2px solid var(--iris)",
    [v(w, field, "border-color"), v(w, field, "outline")]);
  AUX.filter((f) => f !== "aux_quickask.js").forEach(function (f) {
    const hit = read(f).split("\n").filter((l) => /:focus\{[^}]*border-color:color-mix/.test(l));
    if (hit.length) T.check(f + " mixes no focus colour of its own", false, hit[0].trim().slice(0, 140));
  });
  const base = read("index.html");
  T.check("placeholders are --muted at full opacity in every engine",
    /input::placeholder,textarea::placeholder\{color:var\(--muted\);opacity:1\}/.test(base));

  // ---- the Hub's strip -------------------------------------------------------
  const row = d.getElementById("hubctl"), grid = d.getElementById("wgrid");
  row.classList.add("editing"); grid.classList.add("editing");
  const card = d.createElement("div"); card.className = "w";
  card.innerHTML = '<span class="w-title" tabindex="0">t</span><button class="rm">x</button><a href="#">l</a>';
  grid.appendChild(card);
  T.check("it sticks at the page's top", v(w, row, "position", { width: 1000 }) === "sticky" && v(w, row, "top", { width: 1000 }) === "0", v(w, row, "top", { width: 1000 }));
  T.check("(control) the strip is 52px", v(w, d.documentElement, "--strip-h") === "52px" && v(w, row, "height") === "var(--strip-h)");
  // the strip never leaves, so a control focused backwards clears it whether
  // or not Customize is on: its height, and air
  [true, false].forEach(function (on) {
    grid.classList.toggle("editing", on);
    [".w-title", ".rm", "a"].forEach(function (s) {
      const m = /^calc\(var\(--strip-h\) \+ (\d+)px\)$/.exec(v(w, card.querySelector(s), "scroll-margin-top"));
      T.check((on ? "editing: " : "not editing: ") + s + " scrolls into view clear of the strip", !!m && +m[1] >= 8, v(w, card.querySelector(s), "scroll-margin-top"));
    });
  });

  T.check("no page error", (w.__errors || []).length === 0, String((w.__errors || [])[0] || ""));
  T.done();
})().catch(function (e) { console.log("  FAIL crashed " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
