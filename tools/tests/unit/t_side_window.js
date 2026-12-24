// t_side_window.js — which part of the window drags it (dashboard/aux_window.js).
//
// The shell (app/main.swift) gets one band and a list of no-drag rectangles,
// and it decides BEFORE the page hears of a press: a control in the band that
// is not listed is a dead control, and a rectangle left behind by a closed
// sheet is a spot where the window no longer moves. The band is the window's
// top --strip-h at full width, so what has to be listed can live anywhere: the
// sidebar, a page's strip, or something open over both.
//
// The REAL aux_window.js runs in the mini DOM with a fake bridge and a fake
// layout: every element gets a box (__rect) and a level (__z), and
// elementFromPoint answers from those two, topmost first.
"use strict";
const fs = require("fs");
const path = require("path");
const { createWindow, harness, PointerEvent, MouseEvent, FocusEvent } = require("./_a11y_dom.js");
const T = harness();
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const SRC = fs.readFileSync(path.join(REPO, "dashboard", "aux_window.js"), "utf8");

const HTML = '<!doctype html><html><head></head><body>' +
  '<button id="side-toggle">T</button><header id="side"><div class="side-top"></div>' +
  '<div class="seg"><b role="tab" id="tab-hub">Hub</b></div>' +
  '<div id="list"><div class="cs-item" id="row">a conversation</div></div></header>' +
  '<div id="side-scrim"><i data-nodrag id="outside"></i></div>' +
  '<main class="deck"><div class="stage"><div class="view" id="view-hub" tabindex="0">' +
  '<div class="pstrip" id="strip"><span id="hint">Drag to move</span><span id="hand">opens a list</span>' +
  '<button id="add">Add widget</button><button id="custom">Customize</button></div>' +
  '<div id="card"><button id="under">scrolled under the strip</button></div>' +
  '<p id="out">text</p></div></div></main>' +
  '<div class="modal" id="wpop" hidden><section id="pop" role="dialog"><button id="popx">Close</button></section></div>' +
  '<div class="toast" id="toast">A change is waiting</div>' +
  '</body></html>';

function R(x, y, w, h) { return { left: x, top: y, width: w, height: h }; }
function boot(o) {
  o = o || {};
  const w = createWindow({ html: HTML, width: o.width || 1440, height: 900, computedStyle: function (el) {
    let c = "auto";
    for (let n = el; n && n.nodeType === 1; n = n.parentNode) if (n.__cursor) { c = n.__cursor; break; }
    w.__styled = (w.__styled || 0) + 1;
    return { cursor: c, visibility: el.style.visibility || "visible", getPropertyValue: function (k) { return k === "--strip-h" ? (o.strip === undefined ? " 52px" : o.strip) : ""; } };
  } });
  const d = w.document, $ = function (id) { return d.getElementById(id); }, posts = [];
  d.elementFromPoint = function (x, y) {
    w.__hits = (w.__hits || 0) + 1;
    let best = null, bz = -1;
    (function walk(el, z) {
      if (el.__z !== undefined) z = el.__z;
      const r = el.__rect;
      if (r && el.__rendered && !el.__through && x >= r.left && x < r.left + r.width && y >= r.top && y < r.top + r.height && z >= bz) { best = el; bz = z; }
      Array.prototype.forEach.call(el.children, function (c) { walk(c, z); });
    })(d.documentElement, 0);
    return best;
  };
  const W = w.innerWidth;
  d.documentElement.__rect = d.body.__rect = R(0, 0, W, 900);
  $("side").__rect = R(0, 0, 240, 900); $("side").__z = 5;
  d.querySelector(".side-top").__rect = R(0, 0, 240, 52);
  $("side-toggle").__rect = R(80, 2, 28, 28); $("side-toggle").__z = 6;
  d.querySelector(".seg").__rect = R(0, 52, 240, 110); $("tab-hub").__rect = R(8, 56, 224, 32);
  $("list").__rect = R(0, 150, 240, 700); $("row").__rect = R(8, 160, 224, 32);
  $("view-hub").__rect = R(256, 0, W - 272, 900);
  $("strip").__rect = R(256, 0, W - 272, 52); $("strip").__z = 4;
  $("hint").__rect = R(256, 6, 200, 20);
  $("hand").__rect = R(500, 2, 90, 28); $("hand").__cursor = "pointer";
  $("add").__rect = R(W - 240, 2, 110, 28); $("custom").__rect = R(W - 116, 2, 100, 28);
  $("card").__rect = R(256, 20, W - 272, 300); $("under").__rect = R(700, 24, 80, 32);
  $("out").__rect = R(256, 400, 600, 20);
  $("wpop").__rect = R(0, 0, W, 900); $("wpop").__z = 60;
  $("pop").__rect = R(400, 12, 640, 700); $("popx").__rect = R(990, 20, 32, 32);
  $("toast").__rect = R(600, 850, 300, 40); $("toast").__z = 120; $("toast").__through = true;
  if (o.lay) o.lay($, w);
  if (o.bridge !== false) w.webkit = { messageHandlers: { hermesWindow: { postMessage: function (m) { posts.push(JSON.parse(JSON.stringify(m))); } } } };
  w.__run(SRC, "aux_window.js");
  w.__flushTimers(1);
  const api = { w: w, d: d, $: $, posts: posts,
    last: function () { return posts[posts.length - 1]; },
    // would the shell drag for a press here? (main.swift isDraggable)
    drags: function (x, y) {
      const m = posts[posts.length - 1], inside = function (r) { return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h; };
      return !!m && inside(m.band) && !m.nodrag.some(inside);
    },
    move: function (x, y) { d.body.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: x, clientY: y, pointerType: "mouse" })); },
    frame: async function () { await w.__tick(2); w.__flushTimers(1); } };
  return api;
}
async function scenario(name, fn) {
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}

(async function main() {
  console.log("aux_window.js: the drag band and what does not drag");

  await scenario("the band", async function () {
    const a = boot(), m = a.last();
    T.check("one report at the start, in the shell's own format", a.posts.length === 1 && m.action === "dragRegions" && Array.isArray(m.nodrag));
    T.check("the band is the window's full width and --strip-h tall", JSON.stringify(m.band) === '{"x":0,"y":0,"w":1440,"h":52}', m.band);
    T.check("every rectangle is whole pixels, inside the band, with a size", m.nodrag.length > 0 && m.nodrag.every(function (r) {
      return [r.x, r.y, r.w, r.h].every(Number.isInteger) && r.w > 0 && r.h > 0 && r.x >= 0 && r.y >= 0 && r.x + r.w <= 1440 && r.y + r.h <= 52; }), m.nodrag);
    T.check("empty ground beside the window buttons, in the sidebar and in the page strip, drags",
      a.drags(120, 20) && a.drags(700, 5) && a.drags(1100, 20));
    T.check("nothing below the band drags", !a.drags(700, 53));
    T.check("a page that says another strip height gets it", boot({ strip: "44px" }).last().band.h === 44);
    T.check("...and one that says none gets 52", boot({ strip: "" }).last().band.h === 52);
  });

  await scenario("what does not drag", async function () {
    let a = boot();
    T.check("the sidebar's button", !a.drags(94, 20));
    T.check("a page strip's button, outside the sidebar", !a.drags(1380, 20) && !a.drags(1250, 20));
    T.check("the few px round a button that also take its press", !a.drags(1197, 20) && !a.drags(76, 20) && !a.drags(94, 0) && !a.drags(1250, 33));
    T.check("under the buttons the row is the window's again", a.drags(94, 36) && a.drags(1250, 36));
    T.check("anything in a strip that shows a hand, whatever it is made of", !a.drags(545, 20));
    T.check("the strip's plain words do drag", a.drags(300, 20));
    T.check("a control scrolled under the strip is not listed: the strip drags there", a.drags(740, 30));
    T.check("a page that takes focus is not a control (the whole strip would be dead ground)", a.drags(1100, 5));
    a = boot({ lay: function ($) { $("list").__rect = R(0, 0, 240, 850); $("row").__rect = R(8, 10, 170, 32); } });
    T.check("a conversation row (.cs-item) that reaches into the band", !a.drags(60, 20) && a.drags(190, 39), a.last().nodrag);
    for (const [attr, val] of [["onclick", "go()"], ["role", "menuitem"], ["role", "option"], ["draggable", "true"], ["tabindex", "0"], ["contenteditable", "true"], ["data-nodrag", ""]]) {
      a = boot({ lay: function ($) { $("hint").setAttribute(attr, val); } });
      T.check("[" + attr + (val ? "=" + val : "") + "]", !a.drags(300, 20));
    }
    a = boot({ lay: function ($) { $("hint").setAttribute("tabindex", "-1"); } });
    T.check("(control) a title a script may focus (tabindex=-1) still drags", a.drags(300, 20));
    a = boot({ lay: function ($) { $("custom").hidden = true; $("add").__through = true; } });
    T.check("a hidden control, and one that lets the pointer through, are not listed", a.drags(1380, 20) && a.drags(1250, 20));
  });

  await scenario("a sheet over it all", async function () {
    const a = boot();
    T.check("(control) closed: the ground where it opens drags", a.drags(760, 20));
    a.$("wpop").hidden = false;
    await a.frame();
    T.check("open: its panel does not drag, words and padding included", !a.drags(420, 14) && !a.drags(760, 20) && !a.drags(1030, 38), a.last().nodrag);
    T.check("...the dimmed ground beside it does, over the controls it covers too", a.drags(300, 20) && a.drags(1380, 20) && a.drags(94, 20));
    T.check("...as one rectangle, not one per button in it", a.last().nodrag.length === 1);
    a.$("wpop").hidden = true;
    await a.frame();
    T.check("closed: its rectangle is gone and the strip's own are back", a.drags(760, 20) && !a.drags(1380, 20) && !a.drags(94, 20));
    // first-run setup and the GitHub review: a page of their own
    a.$("pop").__rect = R(0, 0, 1440, 900); a.$("popx").__rect = R(1390, 4, 32, 32); a.$("wpop").hidden = false;
    await a.frame();
    T.check("a sheet that fills the window: its own ground moves the window", a.drags(300, 20) && a.drags(720, 39) && a.drags(1100, 5), a.last().nodrag);
    T.check("...its controls do not, and what it covers is not listed", !a.drags(1406, 20) && !a.drags(1388, 20) && a.drags(94, 20) && a.last().nodrag.length === 1, a.last().nodrag);
    a.$("wpop").hidden = true;
    const n = a.d.createElement("div"); n.innerHTML = '<div role="menu" id="late">m</div>';
    n.firstChild.__rect = R(600, 6, 200, 300); n.firstChild.__z = 71;
    a.d.body.appendChild(n);
    await a.frame();
    T.check("a menu added to the page later", !a.drags(700, 20));
    n.hidden = true;
    await a.frame();
    T.check("...and gone again", a.drags(700, 20));
  });

  await scenario("a menu is open", async function () {
    const a = boot(), m = a.d.createElement("div"); m.setAttribute("role", "menu"); m.hidden = true; m.__rect = R(8, 560, 416, 280); m.__z = 71;
    a.$("side").appendChild(m);
    a.move(900, 20); await a.frame();
    T.check("(control) closed, it is nothing to the band", a.drags(700, 5));
    m.hidden = false; a.move(900, 20); await a.frame();
    T.check("the next press anywhere closes it, so none in the band is taken for a drag, wherever the menu is", !a.drags(700, 5) && !a.drags(120, 20) && !a.drags(1439, 39), a.last().nodrag);
    m.style.visibility = "hidden"; a.move(901, 20); await a.frame();
    T.check("one that went out of sight with the sidebar it is in closes nothing", a.drags(700, 5), a.last().nodrag);
    m.style.visibility = ""; a.move(902, 20); await a.frame();
    T.check("(control) back in sight", !a.drags(700, 5));
    m.hidden = true; await a.frame();
    T.check("closed: the band is the window's again before the pointer moves", a.drags(700, 5) && !a.drags(1380, 20), a.last().nodrag);
  });

  await scenario("a double click on something that moves", async function () {
    const a = boot(), w = a.w;
    const click = function (x, y, detail) { const e = new MouseEvent("click", { bubbles: true, clientX: x, clientY: y, detail: detail }); if (e.detail !== detail) e.detail = detail; a.$("hand").dispatchEvent(e); };
    // one painted frame: a timer that is longer than that stays queued
    const frame = async function () { await w.__tick(2); const later = w.__timers.filter(function (t) { return t.ms > 16; });
      later.forEach(function (t) { w.clearTimeout(t.id); }); w.__flushTimers(1); later.forEach(function (t) { w.__timers.push(t); }); };
    // a Settings title brings the sidebar back and stands beside it then
    const fold = function (x) { a.$("hand").__rect = R(x, 2, 90, 28); w.dispatchEvent(new w.CustomEvent("hermes:side", { detail: {} })); };
    click(545, 20, 1); fold(660); await frame();
    T.check("the button went elsewhere: its new place is a control, and the spot just pressed is still the page's", !a.drags(705, 20) && !a.drags(545, 20) && !a.drags(548, 23), a.last().nodrag);
    T.check("...only that spot", a.drags(570, 20) && a.drags(520, 20));
    a.move(900, 20); await frame(); a.move(901, 20); await frame();
    T.check("...and it does not grow", a.drags(570, 20) && a.drags(520, 20));
    w.__flushTimers(1); await a.frame();
    T.check("after the time a double click takes it is empty ground again", a.drags(545, 20) && !a.drags(705, 20), a.last().nodrag);
    const n = a.posts.length;
    click(0, 0, 0); await frame();
    T.check("Enter or Space on a button keeps no spot", !w.__timers.length && a.drags(4, 4) && a.posts.length === n);
    click(545, 300, 1); await frame();
    T.check("nor does a press below the band", !w.__timers.length);
  });

  await scenario("the sidebar over the page", async function () {
    const a = boot({ lay: function ($) { $("side-scrim").__rect = R(0, 0, 1440, 900); $("side-scrim").__z = 5; $("outside").__rect = R(240, 0, 1200, 900); $("side").__z = 6; $("side-toggle").__z = 7; } });
    T.check("a press on the scrim reaches the page, which puts the sidebar away", !a.drags(300, 20) && !a.drags(1100, 5) && !a.drags(1435, 38), a.last().nodrag);
    T.check("...the sidebar's own top row still moves the window, all but its button", a.drags(30, 20) && a.drags(200, 20) && !a.drags(94, 20));
    T.check("...and one rectangle says it all", a.last().nodrag.length === 2, a.last().nodrag);
  });

  await scenario("when it measures", async function () {
    const a = boot(), w = a.w;
    a.$("custom").__rect = R(1000, 2, 100, 28);          // the strip changed on its own
    a.move(900, 300); await a.frame();
    T.check("a pointer far from the band asks for nothing", a.posts.length === 1);
    a.move(900, 70); await a.frame();
    T.check("the pointer coming near it re-measures, before it can press", a.posts.length === 2 && !a.drags(1050, 20) && a.drags(1380, 20));
    w.__hits = 0; for (let i = 0; i < 30; i++) a.move(900 + i, 20);
    const queued = w.__timers.length;
    await a.frame();
    const one = w.__hits; w.__hits = 0; a.move(900, 21); await a.frame();
    T.check("at most once per frame, however many moves", queued === 1 && one > 0 && one === w.__hits, { queued: queued, one: one, again: w.__hits });
    T.check("nothing moved: nothing is sent", a.posts.length === 2);
    a.$("side").__rect = R(-240, 0, 240, 900); a.d.querySelector(".side-top").__rect = R(-240, 0, 240, 52);
    a.$("strip").__rect = R(16, 0, 1408, 52); a.$("hand").__rect = R(200, 8, 90, 24);
    w.dispatchEvent(new w.CustomEvent("hermes:side", { detail: { open: false, page: "hub" } })); await a.frame();
    T.check("the sidebar closing (hermes:side): its button stays one, the strip's own have moved", a.posts.length === 3 && !a.drags(94, 20) && !a.drags(245, 20) && a.drags(545, 20) && a.drags(150, 20), a.last().nodrag);
    w.innerWidth = 900; w.dispatchEvent(new w.Event("resize")); await a.frame();
    T.check("a resize", a.posts.length === 4 && a.last().band.w === 900);
    a.$("hint").setAttribute("role", "button"); a.$("out").dispatchEvent(new FocusEvent("focusin", { bubbles: true })); await a.frame();
    T.check("focus moved by the keyboard", a.posts.length === 5 && !a.drags(300, 20));
    a.$("hint").removeAttribute("role"); a.$("out").dispatchEvent(new MouseEvent("click", { bubbles: true })); await a.frame();
    T.check("a click, once its own handlers ran", a.posts.length === 6 && a.drags(300, 20));
    a.$("hand").__rect = R(560, 8, 90, 24); a.$("hand").dispatchEvent(new MouseEvent("mouseover", { bubbles: true, clientX: 600, clientY: 20 })); await a.frame();
    T.check("something new under a pointer at rest in the band", a.posts.length === 7 && !a.drags(645, 20));
    w.__hits = 0; w.__styled = 0;
    for (let i = 0; i < 50; i++) { a.$("out").textContent = "a streamed reply, token " + i; a.$("out").className = "t" + i;
      a.$("out").dispatchEvent(new MouseEvent("mouseover", { bubbles: true, clientX: 600, clientY: 60 })); }
    await a.frame();
    T.check("a reply streaming under a pointer at rest costs no measure at all", w.__hits === 0 && w.__styled === 0, [w.__hits, w.__styled]);
    w.__flushTimers(5);
    T.check("no timer is left running", !w.__timers.length && !w.__intervals.length);
    T.check("no handler threw", w.__errors.length === 0, w.__errors.map(String));
  });

  await scenario("limits", async function () {
    const a = boot({ width: 2560, lay: function ($) {
      for (let i = 0; i < 120; i++) { const b = $("strip").ownerDocument.createElement("button"); $("strip").appendChild(b); b.__rect = R(260 + i * 18, 14, 2, 12); }
    } });
    T.check("a strip full of tiny controls is sent as a short list that still covers each of them", a.last().nodrag.length <= 40 &&
      Array.from({ length: 120 }, function (x, i) { return a.drags(261 + i * 18, 20); }).every(function (x) { return !x; }), a.last().nodrag.length);
    const b = boot({ bridge: false });
    b.move(900, 20); b.w.dispatchEvent(new b.w.Event("resize")); b.$("wpop").hidden = false; await b.frame();
    T.check("no bridge (a browser): no message, no measuring, not one listener", b.posts.length === 0 && !b.w.__hits && !b.w.__styled &&
      !Object.keys(b.d.__l || {}).length && !Object.keys(b.w.__l || {}).length, [Object.keys(b.d.__l || {}), Object.keys(b.w.__l || {})]);
    const c = boot({ lay: function ($, w) { w.innerWidth = 0; } });
    T.check("a window with no size yet reports nothing (the shell keeps its default band)", c.posts.length === 0);
  });

  T.done();
})().catch(function (e) { console.log("FAIL crashed: " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
