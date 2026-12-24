// Reaudit 2026-12-21, tests-motion-copy-4 — the palette is written out six
// times: index.html's four blocks (:root, the dark media query, and the two
// explicit data-theme blocks) and the _LIGHT/_DARK strings of aux_quickask.js
// and aux_clip.js, which run in the menu-bar popover's own document. Nothing
// compared them, and nothing measured what the text colours read at.
//
//   1. every copy of a theme declares the same tokens with the same values;
//   2. every text token reaches 4.5:1 on each surface it is written on, the
//      status inks on their own 12% tint too; --faint (disabled words) 3:1.
//
// HERMES_REPO points the suite at another tree (a mutated copy must fail).
"use strict";
const fs = require("fs"), path = require("path");
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const { harness } = require("./_a11y_dom.js");

function decls(text) {
  const out = {}, s = text.replace(/\/\*[\s\S]*?\*\//g, "");
  // a data: URI holds ';'-free text here, but it does hold ':' and '{'-free quotes
  s.replace(/(--[\w-]+)\s*:\s*((?:url\("[^"]*"\)|[^;])*);/g, function (_, k, val) { out[k] = val.trim().replace(/\s+/g, " "); return ""; });
  return out;
}
function block(css, from, open) {
  const i = css.indexOf(open, from); if (i < 0) throw new Error("no block " + open);
  return css.slice(i + open.length, css.indexOf("}", i + open.length));
}
function mirror(src, name) {
  const m = new RegExp("var " + name + " =\\n((?:\\s*\"(?:[^\"\\\\]|\\\\.)*\"\\s*\\+?;?\\n)+)").exec(src);
  if (!m) throw new Error("no " + name);
  return decls(Function("return (" + m[1].trim().replace(/;$/, "") + ")")());
}

// ---- colour -----------------------------------------------------------------
function rgba(s) {
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (m) { const h = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1]; return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(1); }
  m = /^rgba?\(([^)]+)\)$/.exec(s);
  if (m) { const p = m[1].split(",").map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
  throw new Error("not a colour: " + s);
}
const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
const alpha = (c, a) => [c[0], c[1], c[2], a];
function lum(c) { return [0.2126, 0.7152, 0.0722].reduce((t, k, i) => { const x = c[i] / 255; return t + k * (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)); }, 0); }
function ratio(a, b) { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }

const T = harness("palette");
try {
  const html = fs.readFileSync(path.join(REPO, "dashboard", "index.html"), "utf8");
  const css = html.slice(html.indexOf("<style"));
  const light = decls(block(css, 0, ":root{")), darkMedia = decls(block(css, css.indexOf("@media (prefers-color-scheme:dark){"), ":root{"));
  const lightX = decls(block(css, 0, ':root[data-theme="light"]{')), darkX = decls(block(css, 0, ':root[data-theme="dark"]{'));
  const qa = fs.readFileSync(path.join(REPO, "dashboard", "aux_quickask.js"), "utf8");
  const clip = fs.readFileSync(path.join(REPO, "dashboard", "aux_clip.js"), "utf8");
  const NEED = ["--iris", "--iris-ink", "--ok", "--warn", "--bad", "--ok-ink", "--warn-ink", "--bad-ink", "--ground", "--ink",
    "--muted", "--faint", "--glass", "--glass-2", "--raised", "--edge", "--hairline", "--field", "--field-edge", "--chip", "--caret"];
  // the theme-independent tokens (radii, type, motion) live in :root alone
  const themed = Object.keys(darkX);
  T.check("the four index.html blocks were read (every palette token present)", [light, darkMedia, lightX, darkX].every((b) => NEED.every((k) => k in b)));

  function same(name, a, b, keys) {
    const bad = keys.filter((k) => a[k] !== b[k]);
    T.check(name, bad.length === 0, bad.slice(0, 4).map((k) => k + ": " + a[k] + " / " + b[k]).join("; "));
  }
  const union = (a, b) => Array.from(new Set(Object.keys(a).concat(Object.keys(b))));
  same("index.html: the explicit light block equals the default one", light, lightX, union(lightX, darkX));
  same("index.html: the explicit dark block equals the dark media query", darkMedia, darkX, union(darkMedia, darkX));
  same("index.html: light and dark declare the same tokens", Object.fromEntries(themed.map((k) => [k, 1])),
    Object.fromEntries(Object.keys(lightX).map((k) => [k, 1])), union(lightX, darkX));
  [["aux_quickask.js", qa], ["aux_clip.js", clip]].forEach(function (m) {
    same(m[0] + ": _LIGHT equals index.html's light block", lightX, mirror(m[1], "_LIGHT"), union(lightX, mirror(m[1], "_LIGHT")));
    same(m[0] + ": _DARK equals index.html's dark block", darkX, mirror(m[1], "_DARK"), union(darkX, mirror(m[1], "_DARK")));
  });

  [["light", lightX], ["dark", darkX]].forEach(function (t) {
    const p = t[1], c = (k) => rgba(p[k]);
    const plates = [["ground", c("--ground")], ["panel", c("--glass")], ["raised", c("--raised")]];
    const surf = plates.concat(plates.map((s) => [s[0] + "+chip", over(c("--chip"), s[1])]), plates.map((s) => [s[0] + "+field", over(c("--field"), s[1])]));
    function low(ink, list, min) {
      const bad = list.map((s) => [s[0], ratio(ink, s[1])]).filter((s) => s[1] < min);
      return bad.map((s) => s[0] + " " + s[1].toFixed(2)).join(", ");
    }
    ["--ink", "--muted"].forEach(function (k) {
      const l = low(c(k), surf, 4.5); T.check(t[0] + ": " + k + " reaches 4.5:1 on every surface", !l, l);
    });
    ["ok", "warn", "bad"].forEach(function (k) {
      const tint = plates.slice(1).map((s) => [s[0] + "+12% tint", over(alpha(c("--" + k), 0.12), s[1])]);
      const l = low(c("--" + k + "-ink"), surf.concat(tint), 4.5);
      T.check(t[0] + ": --" + k + "-ink reaches 4.5:1 on panel, raised, chip and its 12% tint", !l, l);
    });
    T.check(t[0] + ": --iris-ink reaches 4.5:1 on the accent fill", ratio(c("--iris-ink"), c("--iris")) >= 4.5, ratio(c("--iris-ink"), c("--iris")).toFixed(2));
    const f = low(c("--faint"), surf, 3); T.check(t[0] + ": --faint (disabled words) reaches 3:1 on every surface", !f, f);
    const r = low(c("--iris"), surf, 3); T.check(t[0] + ": the focus ring reaches 3:1 on every surface", !r, r);
  });
} catch (e) { T.check("the palettes could be read", false, String(e && e.stack || e)); }
T.done();
