// t_side_shell.js — the sidebar's own behaviour (dashboard/index.html).
//
//   * there or gone: ONE choice for the whole app. The default by the window's
//     width, the owner's stored choice, a store that is corrupt or throws, the
//     store per page an older version wrote; no page ever opens or closes it
//   * the state is on <html> before anything is painted (the first script)
//   * gone, nothing of it is left: no width, no icons, inert. Only its button
//     stays: in the app in one place; where the window has no buttons of its
//     own, over an open sidebar, on the line of the icons in it. It tells what
//     waits behind it
//   * a window under 1000px: it comes up over the page, which is inert, and
//     goes with a pick, Esc or a press outside; that is never stored
//   * ...and the focus: in it while it is up, Tab round it and its button, on
//     the button after, with a ring only for an owner at the keyboard
//   * the window crossing those widths, open or closed
//   * the slide: transform alone, and none of it under reduced motion
//   * the button's names and state, and Control-Command-S: once per press,
//     never with another modifier
//   * :root[data-page] follows the shown view, the old view names included;
//     every page's strip says where you are
//   * the model row is two lines, the name over the state, in every state
//   * the model menu opens up from that row and stays inside the window; the
//     Hub's grid falls to two columns on a narrow page
//
// The REAL index.html (+ aux_agent.js) in the mini DOM; no dashboard.
"use strict";
const fs = require("fs"), path = require("path");
const { bootDashboard, createWindow, computedValue, inlineScripts, DEFAULT_MODELS, harness } = require("./_a11y_dom.js");
const T = harness();
const HTML = fs.readFileSync(path.join(process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", ".."), "dashboard", "index.html"), "utf8");
const KEY = "hermes_side";
// a window n CSS px wide, answering every (min-width) question about it
const px = (n) => (q) => { const m = /min-width:\s*(\d+)px/.exec(q); return !!m && n >= +m[1]; };
const wide = px(1440);
// ...and one that is being resized: the queries that changed tell their listeners
function resize(w, n) {
  w.innerWidth = n;
  w.__mqls.forEach((m) => { if (!/min-width/.test(m.media)) return; const now = px(n)(m.media); if (now !== m.matches) { m.matches = now; m.__ls.forEach((f) => f({ matches: now, media: m.media })); } });
}

// the app's window, which the page reports its drag band to
const IN_APP = (w) => { w.webkit = { messageHandlers: { hermesWindow: { postMessage() {} } } }; };
async function scenario(name, fn) {
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}
const at = (w) => { const r = w.document.documentElement; return [r.getAttribute("data-page"), r.getAttribute("data-side")].join(" "); };
const store = (w) => w.localStorage.getItem(KEY);
const css = (w, el, prop, env) => (computedValue(w, el, prop, null, env) || {}).value;
function boot(o) {
  o = o || {};
  return bootDashboard({ aux: o.aux || [], media: o.media || wide, routes: o.routes, before: function (w) {
    if (o.view) w.localStorage.setItem("hermes_view", o.view);
    if (o.store !== undefined) w.localStorage.setItem(KEY, o.store);
    if (o.before) o.before(w);
  } });
}
// the first script alone, in a document whose <body> has not been parsed
function first(setup, media) {
  const w = createWindow({ html: "<!doctype html><html><head></head></html>", media: media || wide });
  if (setup) setup(w);
  w.__run(inlineScripts(HTML)[0], "first");
  return w;
}

(async function main() {
  console.log("the sidebar: first paint, one choice, gone or over the page, button, shortcut, model row");

  await scenario("first paint", async function () {
    const i = HTML.indexOf("<script"), head = HTML.indexOf("</head>"), css = HTML.indexOf("<style");
    T.check("the first script is in <head>, before the page's own sheet", i > 0 && i < css && css < head);
    T.check("nothing stored: the Hub, and the sidebar beside it", at(first()) === "hub open", at(first()));
    T.check("...at 1100px too, but not under it", at(first(null, px(1100))) === "hub open" && at(first(null, px(1099))) === "hub closed" && at(first(null, px(738))) === "hub closed");
    T.check("on Agent last time: Agent, the sidebar the same", at(first((w) => w.localStorage.setItem("hermes_view", "agent"))) === "agent open");
    T.check("a #settings link: Settings, whatever was shown last",
      at(first((w) => { w.localStorage.setItem("hermes_view", "hub"); w.location.hash = "#settings/models"; })) === "mind open");
    ["console", "desktop"].forEach((v) =>
      T.check("the old view name '" + v + "' is the Agent page", at(first((w) => w.localStorage.setItem("hermes_view", v))) === "agent open"));
    T.check("a view name nobody knows is the Hub", at(first((w) => w.localStorage.setItem("hermes_view", "bogus"))) === "hub open");
    T.check("closed last time: closed before the first paint", at(first((w) => w.localStorage.setItem(KEY, '{"open":false}'))) === "hub closed");
    const dead = first((w) => { w.localStorage.getItem = w.localStorage.setItem = function () { throw new Error("storage is off"); }; });
    T.check("a storage that throws: the defaults, no error", at(dead) === "hub open" && dead.__errors.length === 0, dead.__errors.map(String));
    dead.hermesSide.toggle();
    T.check("...and the button still works for this window", at(dead) === "hub closed");
    T.check("the chosen theme is there too", first((w) => w.localStorage.setItem("hermes_theme", "light")).document.documentElement.getAttribute("data-theme") === "light");
    T.check("...and Auto names no palette", !first((w) => w.localStorage.setItem("hermes_theme", "auto")).document.documentElement.hasAttribute("data-theme"));
  });

  await scenario("one choice for the whole app", async function () {
    let w = await boot({ aux: ["aux_agent.js"] });
    const go = (v) => { w.__run("setView('" + v + "')"); return at(w); }, all = () => [go("hub"), go("agent"), go("mind")].join();
    const button = () => w.document.getElementById("side-toggle");
    T.check("a roomy window: open on every page", all() === "hub open,agent open,mind open", all());
    T.check("nothing is stored until the owner presses", store(w) === null);
    go("agent"); button().click();
    T.check("closed on Agent: closed on every page, and stored once", all() === "hub closed,agent closed,mind closed" && store(w) === '{"open":false}', [all(), store(w)]);
    const kept = store(w);
    w = await boot({ aux: ["aux_agent.js"], store: kept });
    T.check("the next launch reads it", all() === "hub closed,agent closed,mind closed");
    button().click();
    T.check("opened again: open on every page", all() === "hub open,agent open,mind open" && store(w) === '{"open":true}', store(w));
    w = await boot({ aux: ["aux_agent.js"], media: px(1050) });
    T.check("1000 to 1100px: room for both, closed until the owner wants it", all() === "hub closed,agent closed,mind closed");
    button().click();
    T.check("...then it is beside the page, not over it", all() === "hub open,agent open,mind open" && store(w) === '{"open":true}');
    for (const bad of ["not json", "[]", "null", "7", '{"open":1}', '{"hub":false,"agent":false,"mind":false}', '{"agent":true}']) {
      w = await boot({ aux: ["aux_agent.js"], store: bad });
      T.check("a store that is not one choice (" + bad + ") is the default", all() === "hub open,agent open,mind open" && w.__errors.length === 0, w.__errors.map(String));
      button().click();
      T.check("...and the next press writes a good one", store(w) === '{"open":false}' && at(w) === "mind closed", store(w));
    }
  });

  await scenario("the page follows the view", async function () {
    const w = await boot({ aux: ["aux_agent.js"] });
    const seen = []; w.addEventListener("hermes:side", (e) => seen.push([e.detail.page, e.detail.open, e.detail.over].join(" ")));
    const go = (v) => { w.__run("setView('" + v + "')"); return at(w).split(" ")[0]; };
    T.check("hub, agent, mind", [go("agent"), go("mind"), go("hub")].join() === "agent,mind,hub");
    T.check("hermes:side says the page and how the sidebar stands, once per change", seen.join() === "agent true false,mind true false,hub true false", seen);
    T.check("settings, console and desktop go where they lead", [go("settings"), go("console"), go("hub"), go("desktop")].join() === "mind,agent,hub,agent");
    go("hub"); const n = seen.length; w.hermesSide.page("hub"); w.hermesSide.page();
    T.check("no event when nothing changed", seen.length === n && at(w) === "hub open");
    const shown = (id) => css(w, w.document.getElementById(id), "display") !== "none";
    T.check("the conversations are not in the Hub's sidebar", !shown("agent-side"));
    go("agent"); T.check("...they are in Agent's", shown("agent-side"));
  });

  await scenario("gone: nothing of it is left", async function () {
    const w = await boot({ aux: ["aux_agent.js"], before: IN_APP }), d = w.document, $ = (id) => d.getElementById(id), side = $("side"), b = $("side-toggle"), root = d.documentElement;
    const room = () => [css(w, root, "--side-w"), css(w, d.body, "padding-left")].join();
    T.check("open: 240px beside the page, in reach", room() === "240px,var(--side-w)" && css(w, side, "width") === "240px" && !side.inert && css(w, side, "visibility") !== "hidden" && css(w, side, "transform") === undefined, room());
    const place = () => ["position", "top", "left", "width", "height"].map((p) => css(w, b, p)).join();
    const was = place();
    w.hermesSide.toggle();
    T.check("closed: it takes nothing from the page", room() === "0px,var(--side-w)", room());
    T.check("...it is off the edge and hidden, out of the keyboard's and VoiceOver's reach", css(w, side, "transform") === "translateX(-100%)" && css(w, side, "visibility") === "hidden" && side.inert === true);
    T.check("...no rule draws it any narrower: there is no row of icons to come back to", css(w, side, "width") === "240px" && !/72px/.test(HTML.slice(HTML.indexOf("<style"), HTML.indexOf("</style>")).match(/[^}]*data-side[^}]*\}/g).join("")));
    T.check("its button is not in it, and comes before it", !side.contains(b) && b.parentNode === d.body && b === d.body.firstElementChild);
    T.check("...and stands in one place, open or closed: right of the window's buttons", place() === was && was === "fixed,calc(var(--strip-mid) - 14px),var(--side-btn),28px,28px" && css(w, root, "--side-btn") === "80px", [was, place()]);
    const moved = () => css(w, b, "translate") || "none";
    T.check("...and with them there it does not move to either side", moved() === "none" && (w.hermesSide.toggle(), moved() === "none") && (w.hermesSide.toggle(), true), moved());
    root.setAttribute("data-fullscreen", "1");
    T.check("full screen has no such buttons: it takes their place, its icon on the page's own left edge", css(w, root, "--side-btn") === "10px" && moved() === "none", moved());
    w.hermesSide.toggle();
    // its own 6px to the icon, 8 more to the middle of it: 36, where every icon of the sidebar is
    T.check("...and over an open sidebar on the line of the icons in it, by a transform", moved() === "12px 0" && 10 + 12 + 6 + 8 === 36, moved());
    w.hermesSide.toggle();
    root.setAttribute("data-fullscreen", "0");
    T.check("...and gives it back", css(w, root, "--side-btn") === "80px" && moved() === "none");
    T.check("every strip leaves it room", [...d.querySelectorAll(".pstrip")].length >= 2 && [...d.querySelectorAll(".pstrip")].every((s) => css(w, s, "padding-left") === "var(--strip-room)"));
    w.hermesSide.toggle();
    T.check("...and none while the sidebar is there", [...d.querySelectorAll(".pstrip")].every((s) => css(w, s, "padding-left") !== "var(--strip-room)"));
    $("tab-agent").focus(); w.hermesSide.toggle();
    T.check("closed with the focus in it: the focus is on its button", d.activeElement === b, d.activeElement && d.activeElement.id);
    w.hermesSide.toggle(); $("input").focus(); w.hermesSide.toggle();
    T.check("...a focus on the page stays there", d.activeElement === $("input"));
    w.hermesSide.toggle(); $("model-pill").click(); await w.__tick();
    T.check("(setup) the model menu is open", !$("model-menu").hidden);
    b.click(); await w.__tick();
    T.check("the model menu goes with the sidebar", $("model-pill").getAttribute("aria-expanded") === "false");
    $("model-pill").click(); await w.__tick();
    T.check("...and a card that opens it brings the sidebar back", at(w) === "hub open" && !$("model-menu").hidden, at(w));
    T.check("no handler threw", w.__errors.length === 0, w.__errors.map(String));
  });

  await scenario("a browser has no window buttons either", async function () {
    const w = await boot(), root = w.document.documentElement;
    T.check("no shell to report to: the page is in a browser, and lies as in full screen", root.hasAttribute("data-browser") && css(w, root, "--side-btn") === "10px");
    const app = await boot({ before: IN_APP }), r = app.document.documentElement;
    T.check("in the app: right of its buttons", !r.hasAttribute("data-browser") && css(app, r, "--side-btn") === "80px");
  });

  await scenario("the row has one middle", async function () {
    const LINE = 52 / 2;
    const w = await boot({ aux: ["aux_agent.js", "aux_settings_shell.js"], before: IN_APP }), d = w.document, $ = (id) => d.getElementById(id), root = d.documentElement; await w.__tick();
    const flat = (v) => String(v).replace(/var\((--[a-z-]+)\)/g, (_, k) => flat(css(w, root, k)));
    const sum = (v) => { const s = flat(v).replace(/calc/g, "").replace(/px/g, ""); return /^[\d\s.()*+/-]+$/.test(s) ? Function("return " + s)() : NaN; };
    const num = (el, p) => sum(css(w, el, p));
    const btn = () => num($("side-toggle"), "top") + num($("side-toggle"), "height") / 2;
    const strips = [...d.querySelectorAll(".pstrip")];
    const mid = (s) => num(s, "height") / 2;          // border-box, and no padding (below)
    T.check("(setup) the strips of the Hub, the Agent page and every section of Settings", strips.length === 16, strips.length);
    const seen = {};
    const look = (at) => { seen[at] = [btn(), ...new Set(strips.map(mid))].join(); };
    look("open"); w.hermesSide.toggle(); look("closed"); root.setAttribute("data-fullscreen", "1"); look("closed, full screen"); w.hermesSide.toggle(); look("open, full screen"); root.setAttribute("data-fullscreen", "0");
    T.check("the sidebar's button and the middle of every page's strip are on it, open and closed, in full screen too", Object.keys(seen).length === 4 && Object.values(seen).every((v) => v === LINE + "," + LINE), seen);
    T.check("...what a strip holds is centred in it", strips.every((s) => css(w, s, "align-items") === "center" && css(w, s, "display") === "flex" && css(w, s, "box-sizing") === "border-box" && ["padding", "padding-top", "padding-bottom", "border-bottom"].every((p) => css(w, s, p) === undefined)));
    const btns = strips.flatMap((s) => [...s.querySelectorAll("button")]).filter((b) => !b.closest(".ctxmenu") && !b.matches(".set-list")).concat($("ag-railbtn"));
    T.check("...its buttons are the sidebar button's size, 12px clear of the window's edge", btns.length >= 4 && btns.every((b) => num(b, "height") === 28 && num(b, "min-height") === 28) && num($("side-toggle"), "height") === 28 && num($("side-toggle"), "top") === 12,
      btns.map((b) => [b.id || b.className, css(w, b, "height"), css(w, b, "min-height")].join()));
    T.check("...and a focus ring on one is not cut off there", ["hub:add-widget", "hub:edit-toggle", "agent:ag-title"].every((x) => { const [v, id] = x.split(":"), b = $(id);
      w.__run("setView('" + v + "')"); b.classList.add("show"); b.focus(); return b === d.activeElement && css(w, b, "outline-offset") === "0"; }), d.activeElement.id);
    const tabs = d.querySelector("#agent-rail .railtabs");
    T.check("the panel's tabs are on it, and the button that opens it", css(w, tabs, "padding") === "0" && num(tabs.querySelector("b"), "height") === 28 &&
      sum(css(w, tabs, "margin").replace(/ 36px 10px -8px$/, "")) + 28 / 2 === LINE && num($("ag-railbtn"), "top") + 28 / 2 === LINE, [css(w, tabs, "margin"), css(w, $("ag-railbtn"), "top")]);
    T.check("no handler threw", w.__errors.length === 0, w.__errors.map(String));
  });

  await scenario("where you are", async function () {
    const w = await boot({ aux: ["aux_agent.js"], routes: { "/api/sessions": { sessions: [{ id: "a", title: "Weather this weekend" }, { id: "b", title: "Plan the move" }], total: 2 } } });
    const d = w.document, t = d.getElementById("ag-title"), h = d.querySelector("#hubctl .pstrip-t"); await w.__tick();
    T.check("the Hub's strip starts with its name", h === d.getElementById("hubctl").firstElementChild && h.textContent === "Hub" && h.tagName === "H2");
    w.__run("setView('agent')"); await w.__tick();
    T.check("the Agent page's has the open conversation's: a new one, at first", t.textContent === "New conversation" && !!t.closest(".pstrip"), t.textContent);
    T.check("...whether the sidebar shows which it is or not", css(w, t, "display") !== "none" && (w.hermesSide.toggle(), css(w, t, "display") !== "none"));
    const s = d.getElementById("sessions"); s.value = "a"; s.onchange({ target: s }); await w.__tick();
    T.check("another one opened: its name", t.textContent === "Weather this weekend", t.textContent);
    d.getElementById("newchat").click(); await w.__tick();
    T.check("a new one is named too", t.textContent === "New conversation", t.textContent);
  });

  await scenario("a narrow window: over the page", async function () {
    const w = await boot({ aux: ["aux_agent.js"], media: px(900), store: '{"open":true}', routes: { "/api/sessions/meta": { ok: true }, "/api/sessions": { sessions: [{ id: "a", title: "Weather this weekend" }, { id: "b", title: "Plan the move" }], total: 2 } } });
    const d = w.document, $ = (id) => d.getElementById(id), deck = d.querySelector(".deck"), b = $("side-toggle"), scrim = $("side-scrim"), root = d.documentElement;
    w.__run("setView('agent')"); await w.__tick(); await w.__run("renderChatSide()"); await w.__tick();
    const over = async () => { if (!w.hermesSide.open()) { b.focus(); b.click(); await w.__tick(); } return at(w); };
    T.check("closed, whatever is stored for a window with room", at(w) === "agent closed" && css(w, scrim, "visibility") === "hidden" && css(w, scrim, "pointer-events") === "none");
    T.check("the button brings it up over the page, which keeps its width", (await over()) === "agent over" && css(w, root, "--side-w") === "0px" && b.getAttribute("aria-expanded") === "true" && b.getAttribute("aria-label") === "Hide sidebar", at(w));
    T.check("...a scrim between them, under the sidebar", css(w, scrim, "visibility") === "visible" && css(w, scrim, "pointer-events") === "auto" && +css(w, scrim, "z-index") < +css(w, $("side"), "z-index") && +css(w, scrim, "z-index") > 20);
    T.check("...the page is out of reach, the sidebar is not, and has the focus", deck.inert === true && $("side").inert === false && $("side").contains(d.activeElement), d.activeElement && d.activeElement.id);
    T.check("nothing about it is stored", store(w) === '{"open":true}', store(w));
    const gone = () => at(w).endsWith("closed") && deck.inert === false && $("side").inert === true;
    let e = w.__key(d.activeElement, "Escape"); await w.__tick();
    T.check("Esc takes it away, and the focus is on its button", gone() && e.defaultPrevented && d.activeElement === b, [at(w), d.activeElement && d.activeElement.id]);
    e = w.__key(b, "Escape");
    T.check("...the next Esc is not its business", !e.defaultPrevented && gone());
    await over(); scrim.click();
    T.check("a press outside takes it away", gone());
    await over(); b.click();
    T.check("so does its button", gone());
    await over(); $("tab-hub").click(); await w.__tick();
    T.check("a page is a pick: shown, and the sidebar is gone", gone() && at(w) === "hub closed", at(w));
    await over(); $("tab-hub").click(); await w.__tick();
    T.check("...the page already shown too", gone());
    w.__run("setView('agent')"); await w.__tick(); await w.__run("renderChatSide()"); await w.__tick();
    const row = () => [...d.querySelectorAll("#cs-convos .cs-item")].find((x) => /Plan the move/.test(x.textContent));
    await over(); const acts = row().querySelector(".cs-acts button"); if (acts) acts.click(); await w.__tick();
    T.check("what a row does to itself is not a pick", !!acts && at(w) === "agent over", at(w));
    w.document.querySelectorAll(".ctxmenu").forEach((m) => { m.hidden = true; });
    await over(); row().click(); await w.__tick();
    T.check("a conversation is a pick", gone(), at(w));
    await over(); row().querySelector(".cs-acts").click(); await w.__tick();
    T.check("...pressed between its own buttons too", gone(), at(w));
    await over(); $("cs-new").click(); await w.__tick();
    T.check("New is one", gone());
    await over(); $("cs-q").focus(); $("cs-q").value = "lease"; $("cs-q").dispatchEvent(new w.Event("input", { bubbles: true })); await w.__tick();
    T.check("a search goes on in the page, where its results are", gone() && $("chat-q").value === "lease" && $("cs-q").value === "" && !$("chat-q").hidden, [at(w), $("chat-q").value, $("cs-q").value]);
    $("chat-q").value = ""; w.__run("cvCloseFind()");
    await over(); $("cs-q").focus(); w.__key($("cs-q"), "Escape"); await w.__tick();
    T.check("Esc in the empty search field is for the sidebar", gone(), at(w));
    // a double click on a row: it is gone after the first press, the second is on the page
    let hit = 0; const under = $("agent-stream"); under.addEventListener("click", () => { hit++; });
    const second = (el, n) => el.dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true, detail: n }));
    await over(); second($("tab-agent"), 1); second(under, 2); await w.__tick();
    T.check("the second press of a double click on a row does nothing to what was under it", gone() && hit === 0, [at(w), hit]);
    second(under, 1); T.check("...a press of its own does", hit === 1);
    w.Date.now = ((real) => () => real() + 501)(w.Date.now); second(under, 2);
    T.check("...and so does a double click on the page, a moment later", hit === 2);
    // a menu over it goes first
    await over(); $("model-pill").click(); await w.__tick();
    w.__key(d.activeElement, "Escape"); await w.__tick();
    T.check("with the model menu open, Esc is the menu's first", at(w) === "agent over" && $("model-pill").getAttribute("aria-expanded") === "false", at(w));
    w.__key(d.activeElement, "Escape"); await w.__tick();
    T.check("...then the sidebar's", gone());
    // the Agent page's rail is under it
    const s = d.querySelector(".stage"); s.getBoundingClientRect = () => ({ top: 0, bottom: 600, left: 0, right: 868, width: 868, height: 600 });
    $("ag-railbtn").click(); await w.__tick();
    T.check("(setup) the rail is open over the page", $("agent-rail").classList.contains("open"));
    await over(); w.__click($("side")); T.check("the sidebar over it is not a press outside it", $("agent-rail").classList.contains("open") && at(w) === "agent over");
    w.__key(d.activeElement, "Escape"); await w.__tick();
    T.check("Esc closes the one on top, the sidebar", gone() && $("agent-rail").classList.contains("open"));
    w.__key(d.activeElement, "Escape"); await w.__tick();
    T.check("...and then the rail", !$("agent-rail").classList.contains("open"));
    w.hermesSide.show(); T.check("show() brings it up", at(w) === "agent over"); w.hermesSide.show(); T.check("...and leaves one that is up alone", at(w) === "agent over");
    T.check("no handler threw", w.__errors.length === 0, w.__errors.map(String));
  });

  // WebKit focuses no button that is pressed and rings whatever a script then
  // focuses, so what is asked of focus() counts here, not only where it lands
  await scenario("the focus, there and back", async function () {
    const w = await boot({ aux: ["aux_agent.js", "aux_settings_shell.js"], media: px(900), routes: { "/api/sessions": { sessions: [{ id: "a", title: "Weather this weekend" }, { id: "b", title: "Plan the move" }], total: 2 } } });
    const d = w.document, $ = (id) => d.getElementById(id), b = $("side-toggle"), scrim = $("side-scrim"), id = () => (d.activeElement === d.body ? "body" : d.activeElement.id || d.activeElement.className);
    let asked = null; const P = w.HTMLElement.prototype, real = P.focus;
    P.focus = function (o) { asked = !(o && o.focusVisible === false); return real.call(this, o); };
    const ring = () => id() + (asked ? ", rung" : ", quiet"), wait = () => w.__tick();
    d.querySelectorAll('[aria-modal="true"]').forEach((x) => { x.hidden = true; });   // the mini DOM lays out what a class hides
    // what a press does: the pointer goes down, the mouse too, and what has the
    // focus loses it unless the control holds the press back; then the click
    const press = async (el) => {
      el.dispatchEvent(new w.Event("pointerdown", { bubbles: true }));
      const m = new w.MouseEvent("mousedown", { bubbles: true, cancelable: true }); el.dispatchEvent(m);
      if (!m.defaultPrevented) d.activeElement.blur();
      w.__click(el); await wait();
    };
    w.__run("setView('agent')"); await wait(); await w.__run("renderChatSide()"); await wait();
    $("input").focus(); await press(b);
    T.check("pressed: the focus is in it, and nothing is ringed", at(w) === "agent over" && ring() === "tab-agent, quiet", ring());
    await press(b);
    T.check("...pressed again: back in the field it came from", at(w) === "agent closed" && ring() === "input, quiet", ring());
    $("input").blur(); await press(b); await press(scrim);
    T.check("nothing had it before: a press outside leaves it on the button", at(w) === "agent closed" && ring() === "side-toggle, quiet", ring());
    await press(b); await press($("side").querySelector(".side-top"));
    T.check("(setup) a press on its empty part takes the focus from it", at(w) === "agent over" && id() === "body", id());
    w.__key(d.body, "Escape"); await wait();
    T.check("...and Esc still ends on the button, for the keyboard with a ring", at(w) === "agent closed" && ring() === "side-toggle, rung", ring());
    b.blur(); await press(b); await press($("cs-new"));
    T.check("New, pressed: not nowhere", at(w) === "agent closed" && id() !== "body", id());
    w.__run("setView('mind')"); await wait(); d.activeElement.blur(); b.dispatchEvent(new w.Event("pointerdown", { bubbles: true }));
    d.querySelector(".set-panel:not([hidden]) .set-list").click(); await wait();
    T.check("the section's name, pressed: its row has the focus, quietly", at(w) === "mind over" && d.activeElement === d.querySelector(".set-item.on") && !asked, ring());
    w.hermesSide.away(); await wait();
    w.__key(b, "s", { code: "KeyS", ctrlKey: true, metaKey: true }); await wait();
    T.check("the shortcut: ringed", at(w) === "mind over" && ring() === "tab-mind, rung", ring());
    // Tab goes round the sidebar and its button: the page is under the scrim
    const all = [...$("side").querySelectorAll("button,input,[tabindex]")].filter((x) => x.tabIndex >= 0 && !x.disabled && x.getClientRects().length && !x.closest("[hidden]")), last = all[all.length - 1];
    last.focus(); let e = w.__key(last, "Tab");
    T.check("Tab from its last control goes to its button", e.defaultPrevented && d.activeElement === b, id());
    e = w.__key(b, "Tab", { shiftKey: true });
    T.check("...and Shift+Tab from the button to the last one", e.defaultPrevented && d.activeElement === last, id());
    all[1].focus(); e = w.__key(all[1], "Tab"); T.check("...in between it is the browser's own", !e.defaultPrevented);
    const sheet = d.createElement("div"); sheet.setAttribute("aria-modal", "true"); sheet.innerHTML = "<button>x</button>"; d.body.appendChild(sheet);
    last.focus(); e = w.__key(last, "Tab"); T.check("...and none of its business under a modal sheet", !e.defaultPrevented && d.activeElement === last); sheet.remove();
    w.hermesSide.away(); await wait(); resize(w, 1440); w.hermesSide.show(); last.focus(); e = w.__key(last, "Tab");
    T.check("beside the page Tab goes on into the page", at(w) === "mind open" && !e.defaultPrevented);
    // beside the page too, a press on the button leaves the owner's typing alone
    w.__run("setView('agent')"); await wait(); $("input").focus(); await press(b);
    T.check("typing goes on through a press on the button", at(w) === "agent closed" && id() === "input", id());
    await press(b); $("cs-q").focus(); await press(b);
    T.check("...but what was in the sidebar is on the button", at(w) === "agent closed" && ring() === "side-toggle, quiet", ring());
    // Esc from the button, the sidebar gone, is for the page: Customize
    w.__run("setView('hub');setHubEditing(true)"); await wait(); b.focus(); w.__key(b, "Escape"); await wait();
    T.check("Customize ends with Esc from the button too", w.__run("hubEditing") === false);
    P.focus = real;
    T.check("no handler threw", w.__errors.length === 0, w.__errors.map(String));
  });

  await scenario("the search that moves to the page", async function () {
    const w = await boot({ aux: ["aux_agent.js"], media: px(900) }), d = w.document, $ = (id) => d.getElementById(id);
    w.__run("setView('agent')"); await w.__tick(); w.hermesSide.toggle(); await w.__tick();
    const q = $("cs-q"), put = async (v, type, composing) => { q.value = v; const e = new w.Event(type, { bubbles: true }); e.isComposing = !!composing; q.dispatchEvent(e); await w.__tick(); };
    q.focus(); await put("\u00b4", "input", true); await put("\u00e9", "input", true);
    T.check("a letter still being composed stays where it is typed", at(w) === "agent over" && d.activeElement === q && $("chat-q").value === "", [at(w), $("chat-q").value]);
    await put("\u00e9", "compositionend");
    T.check("...and goes over whole", at(w) === "agent closed" && d.activeElement === $("chat-q") && $("chat-q").value === "\u00e9" && q.value === "", [at(w), $("chat-q").value, q.value]);
    w.__key($("chat-q"), "Escape"); await w.__tick();
    T.check("Esc there: the field is gone, the conversation's title has the focus", $("chat-q").hidden && $("cvfind").hidden && d.activeElement === $("ag-title"), d.activeElement && d.activeElement.id);
  });

  await scenario("the window crosses the widths", async function () {
    let w = await boot(), d = w.document;
    const walk = (...n) => n.map((x) => { resize(w, x); return at(w).split(" ")[1]; }).join();
    T.check("nothing chosen: there from 1100px, gone under it", walk(1099, 1000, 999, 738, 1000, 1100) === "closed,closed,closed,closed,closed,open");
    resize(w, 900); w.hermesSide.toggle();
    T.check("up over the page, then the window grows: it takes its place beside it", at(w) === "hub over" && walk(1440) === "open" && !d.querySelector(".deck").inert && !d.getElementById("side").inert);
    T.check("...and shrinks: gone, not over the page", walk(900) === "closed" && !d.querySelector(".deck").inert);
    w.hermesSide.toggle(); T.check("...a width in between changes nothing about it", walk(800) === "over" && walk(738) === "over"); w.hermesSide.toggle();
    T.check("none of it was stored", store(w) === null, store(w));
    w = await boot({ store: '{"open":false}' }); d = w.document;
    T.check("closed by the owner: closed at every width", walk(1050, 900, 1000, 1440) === "closed,closed,closed,closed");
    w = await boot({ store: '{"open":true}' }); d = w.document;
    T.check("open by the owner: beside the page wherever there is room", walk(1050, 1000, 999, 1000) === "open,open,closed,open");
    d.getElementById("model-pill").focus(); resize(w, 900);
    T.check("...and a focus in it is not lost when the room goes", d.activeElement === d.getElementById("side-toggle"), d.activeElement && d.activeElement.id);
  });

  await scenario("the slide", async function () {
    // boxes: the sidebar, the strip's title, the grid; each answers for the state
    async function scene(o) {
      const w = await boot(o), d = w.document, r = d.documentElement, side = d.getElementById("side"), grid = d.getElementById("wgrid"), ctl = d.getElementById("hubctl");
      const box = (el, open, closed) => { el.getBoundingClientRect = () => { const x = r.getAttribute("data-side") === "open" ? open : closed; return { left: x, right: x + 100, top: 0, bottom: 40, width: 100, height: 40 }; }; };
      box(side, 0, -240); box(grid, 256, 16); [...ctl.children].forEach((c) => box(c, 1200, 1200)); box(ctl.firstElementChild, 256, 118);
      const go = () => { w.hermesSide.toggle(); return [side, ctl.firstElementChild, grid, d.getElementById("add-widget")].map((e) => (e.hasAttribute("data-gliding") ? e.style.getPropertyValue("--glide") : "-")).join(); };
      return { w, go, grid, side };
    }
    let s = await scene({});
    T.check("closing: each part from where it was; what did not move stays", s.go() === "0px,138px,240px,-", s.w.document.querySelectorAll("[data-gliding]").length);
    T.check("opening: the way back", s.go() === "-240px,-138px,-240px,-");
    s.w.__flushTimers(1);
    T.check("landed: no mark is left behind", !s.w.document.querySelector("[data-gliding]") && !s.grid.style.getPropertyValue("--glide"));
    const sheet = HTML.slice(HTML.indexOf("<style"), HTML.indexOf("</style>")), frames = sheet.match(/@keyframes glide(New)?\{(?:[^{}]*\{[^{}]*\})+\}/g) || [];
    T.check("only transform and opacity travel", frames.length === 2 && frames.every((f) => (f.match(/[a-z-]+(?=:)/g) || []).every((p) => /^(transform|opacity|visibility|--glide)$/.test(p))), frames);
    const attr = await scene({}); attr.w.document.documentElement.setAttribute("data-reduce", "");
    T.check("the app's reduced motion: at once", attr.go() === "-,-,-,-");
    const os = await scene({ media: (q) => /reduced-motion:\s*reduce/.test(q) || wide(q) });
    T.check("the system's: at once", os.go() === "-,-,-,-");
    // ...and no transition either, as with the app's own switch: a short one
    // holds visibility a frame longer, and nothing in it could take the focus
    const kill = (HTML.match(/@media \(prefers-reduced-motion:reduce\)\{\s*(?:\/\*[\s\S]*?\*\/\s*)?\*,\*::before,\*::after\{([^}]*)\}/) || [])[1] || "";
    T.check("...with no transition left anywhere, not a short one", /(^|;)transition:none !important/.test(kill) && !/transition-duration/.test(kill), kill);
    const hidden = await scene({}); hidden.w.document.hidden = true;
    T.check("a window nobody sees: at once", hidden.go() === "-,-,-,-");
    const size = await scene({}); resize(size.w, 900);
    T.check("a window that lost the room: at once", at(size.w) === "hub closed" && !size.w.document.querySelector("[data-gliding]"));
  });

  await scenario("the button and the shortcut", async function () {
    const w = await boot(), d = w.document, b = d.getElementById("side-toggle");
    const say = () => [b.getAttribute("aria-expanded"), b.getAttribute("aria-label"), b.title].join(" | ");
    T.check("open: 'Hide sidebar', expanded", say() === "true | Hide sidebar | Hide sidebar (Control-Command-S)", say());
    T.check("it names what it opens", b.getAttribute("aria-controls") === "side" && !!d.getElementById("side") && b.tagName === "BUTTON");
    b.click();
    T.check("closed: 'Show sidebar', not expanded", say() === "false | Show sidebar | Show sidebar (Control-Command-S)" && at(w) === "hub closed", say());
    const press = (init) => w.__key(d.body, "s", Object.assign({ code: "KeyS", ctrlKey: true, metaKey: true }, init));
    let e = press();
    T.check("Control-Command-S does the same, and is consumed", at(w) === "hub open" && e.defaultPrevented && store(w) === '{"open":true}');
    e = press({ repeat: true });
    T.check("held down, it stays there", at(w) === "hub open");
    [["Command-S", { ctrlKey: false }], ["Control-S", { metaKey: false }], ["with Shift", { shiftKey: true }], ["with Option", { altKey: true }], ["another key", { code: "KeyD" }]].forEach(function (x) {
      e = press(x[1]);
      T.check(x[0] + ": not ours", at(w) === "hub open" && !e.defaultPrevented);
    });
    press();
    T.check("pressed again: gone", at(w) === "hub closed" && b.getAttribute("aria-expanded") === "false");
    const sheet = d.createElement("div"); sheet.setAttribute("aria-modal", "true"); d.body.appendChild(sheet);
    e = press();
    T.check("behind a modal sheet: consumed, and the sidebar stays as it is", at(w) === "hub closed" && e.defaultPrevented && store(w) === '{"open":false}');
    sheet.hidden = true; press(); T.check("...a closed sheet is not in the way", at(w) === "hub open"); sheet.remove();
    T.check("no handler threw", w.__errors.length === 0, w.__errors.map(String));
  });

  await scenario("what waits behind a closed one", async function () {
    const w = await boot(), d = w.document, b = d.getElementById("side-toggle"), dot = () => (computedValue(w, b, "background", "after") || {}).value;
    w.__run("setModel(true)"); await w.__tick();
    const cue = () => [b.getAttribute("data-cue") || "-", b.getAttribute("aria-label")].join(" | ");
    T.check("nothing waits: no mark", cue() === "- | Hide sidebar", cue());
    w.hermesSide.toggle();
    const tab = d.getElementById("tab-mind"), upd = d.createElement("i"); upd.className = "upd-dot"; tab.appendChild(upd); await w.__tick();
    T.check("an update (the dot on Settings)", cue() === "new | Show sidebar. An update is available" && dot() === "var(--ink)", [cue(), dot()]);
    w.__run("setModel(false)"); await w.__tick();
    T.check("a model that is down comes before it", cue() === "off | Show sidebar. The local model is offline" && dot() === "var(--bad)", [cue(), dot()]);
    w.__run("turnSet('j1','other','waiting for approval',true)"); await w.__tick();
    T.check("an approval in any conversation before both", cue() === "wait | Show sidebar. An action is waiting for your approval" && dot() === "var(--warn)" && / An action is waiting/.test(b.title), [cue(), dot()]);
    w.hermesSide.toggle();
    T.check("open, the rows say it: no dot, the plain name", dot() === undefined && b.getAttribute("aria-label") === "Hide sidebar", [cue(), dot()]);
    w.hermesSide.toggle(); w.__run("turnEnd('j1');setModel(true)"); await w.__tick(); upd.remove(); await w.__tick();
    T.check("all answered: no mark", cue() === "- | Show sidebar", cue());
  });

  await scenario("the model row", async function () {
    const models = (x) => Object.assign(JSON.parse(JSON.stringify(DEFAULT_MODELS)), x);
    const w = await boot(), d = w.document, $ = (id) => d.getElementById(id);
    const row = () => [$("p-model-n").textContent, $("p-model-t").textContent, $("p-model").className].join(" | ");
    const load = async (x) => { w.__run("agentPaused=agentIdle=modelLoading=agentBusy=false;modelOnline=true"); w.__routes["/api/models"] = models(x); await w.__run("loadModels()"); await w.__tick(); return row(); };
    T.check("the name is over the state, in one button", $("model-pill").contains($("p-model-n")) && $("p-model-n").nextElementSibling === $("p-model-t"));
    T.check("awake", (await load({})) === "Primary 27B | Awake | pdot on", row());
    T.check("asleep", (await load({ idle_suspended: true })) === "Primary 27B | Asleep | pdot idle", row());
    T.check("paused", (await load({ paused: true })) === "Primary 27B | Paused | pdot paused", row());
    await load({});
    w.__run("setModel(false)"); T.check("offline", row() === "Primary 27B | Offline | pdot off", row());
    w.__run("setModel(true)");
    w.__run("setAgentState('writing…')"); T.check("writing", row() === "Primary 27B | Writing… | pdot busy", row());
    w.__run("setAgentState('waiting for approval')"); T.check("waiting for the owner", row() === "Primary 27B | Waiting for approval | pdot busy wait", row());
    w.__run("setAgentState('Waking the model…')"); T.check("starting", row() === "Primary 27B | Starting | pdot busy starting", row());
    T.check("the title says all of it", /^Primary 27B · Starting/.test($("model-pill").title), $("model-pill").title);
    w.__run("setAgentState(null)"); await w.__tick(); await w.__tick();
    T.check("the turn is over: awake again", row() === "Primary 27B | Awake | pdot on", row());
    T.check("no handler threw", w.__errors.length === 0, w.__errors.map(String));
  });

  await scenario("the menu and the grid", async function () {
    const w = await boot(), d = w.document, v = (el, p) => (computedValue(w, el, p) || {}).value;
    const m = d.getElementById("model-menu"), foot = d.querySelector(".side-foot"), pill = d.getElementById("model-pill");
    T.check("the menu is the model row's own, and opens up from it", m.parentNode === pill.parentNode && /^calc\(100% \+ 4px\)$/.test(v(m, "bottom")) && v(m, "top") === undefined, v(m, "bottom"));
    // what is under it: its 4px gap, the 44px row, the foot's own bottom padding
    const under = 4 + parseInt(v(pill, "height"), 10) + parseInt(String(v(foot, "padding")).split(" ")[2], 10);
    const cap = /^calc\(100vh - (\d+)px - var\(--strip-h\)\)$/.exec(v(m, "max-height")), strip = parseInt(v(d.documentElement, "--strip-h"), 10);
    T.check("...at most up to the window buttons' strip, at any window height", !!cap && strip === 52 && +cap[1] - under >= 0, [cap && cap[1], under, strip]);
    T.check("...and it scrolls inside", v(m, "overflow-y") === "auto" && v(m, "max-width") === "calc(100vw - 24px)");
    T.check("the sidebar stands over the page and under every sheet",
      +v(d.getElementById("side"), "z-index") > 20 && +v(d.getElementById("side"), "z-index") < 50 && +v(d.getElementById("wpop"), "z-index") >= 60);
    const css = HTML.slice(HTML.indexOf("<style"), HTML.indexOf("</style>"));
    const grid = d.getElementById("wgrid"), wide = grid.appendChild(d.createElement("div")), at = (el, p, page) => computedValue(w, el, p, null, { page: page }).value;
    wide.className = "w size-wide";
    T.check("a page of 760px or less: two tiles across, and a wide widget spans both",
      [760, 761].map((n) => at(grid, "grid-template-columns", n) + "/" + at(wide, "grid-column", n)).join() ===
        "repeat(2,minmax(0,1fr))/span 2,repeat(4,1fr)/span 4");
    T.check("...and its rows follow their content when the sidebar changes its width", v(d.getElementById("wgrid"), "grid-auto-rows") === "max-content");
    T.check("...the page area is what is measured, not the window", /hermesRoom\(document\.querySelector\('\.stage'\),\[/.test(HTML) &&
      !/@media \(max-width:\d+px\)\{[^}]*\.wgrid/.test(css));
  });

  T.done();
})().catch(function (e) { console.log("FAIL crashed: " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
