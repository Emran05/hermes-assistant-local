// C93 (docs/audits/2026-10-21-codebase-audit.md) — the page switcher and the
// way to Settings could not be operated from the keyboard: the tabs were
// <b role=tab> nothing could focus, and the theme and Reduce motion were
// click-only rows.
//
// The three pages are now one tab list in the sidebar, Settings included, and
// what the old Preferences menu held is in Settings > Appearance & Layout.
//
// The REAL index.html + aux_prefs.js + aux_settings_shell.js + aux_agent.js run
// in the mini DOM (_a11y_dom.js). Which tabs are hidden comes from the page's
// own CSS, evaluated by the mini cascade.
"use strict";
const { bootDashboard, computedValue, harness } = require("./_a11y_dom.js");
const T = harness();
async function scenario(name, fn) {
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 3).join(" | ")); }
}
function cssDisplay(w, el) {
  const v = computedValue(w, el, "display");
  el.__cssHidden = !!(v && v.value === "none");
}

const AUX = ["aux_prefs.js", "aux_settings_shell.js", "aux_agent.js"];
const settle = async (w, n) => { for (let i = 0; i < (n || 8); i++) await w.__tick(); };

(async function main() {
  console.log("C93: the page switcher and the Appearance rows from the keyboard");
  const w = await bootDashboard({ aux: AUX });
  const d = w.document;
  const $ = function (id) { return d.getElementById(id); };

  await scenario("page switcher", async function () {
    const tabs = ["tab-hub", "tab-agent", "tab-mind", "tab-console"].map($);
    tabs.forEach(function (t) { if (t) cssDisplay(w, t); });
    const hub = $("tab-hub"), agent = $("tab-agent"), mind = $("tab-mind");
    T.check("Hub, Agent and Settings are shown, Console is not",
      !hub.__cssHidden && !agent.__cssHidden && !mind.__cssHidden && (!$("tab-console") || $("tab-console").__cssHidden));
    T.check("the active tab is the switcher's one Tab stop", hub.tabIndex === 0 && agent.tabIndex === -1 && mind.tabIndex === -1,
      tabs.map(function (t) { return t && t.id + ":" + t.tabIndex; }));
    hub.focus();
    T.check("the Hub tab can take focus", d.activeElement === hub);
    w.__key(hub, "ArrowRight");
    T.check("ArrowRight moves to Agent", d.activeElement === agent, d.activeElement && d.activeElement.id);
    T.check("...and the Tab stop moves with it", agent.tabIndex === 0 && hub.tabIndex === -1);
    T.check("moving does not switch the view by itself", hub.classList.contains("on"));
    let ev = w.__key(agent, "Enter");
    T.check("Enter switches to the Agent view", agent.classList.contains("on") && agent.getAttribute("aria-selected") === "true" && !$("view-agent").hidden);
    T.check("Enter is consumed", ev.defaultPrevented);
    T.check("focus stays on the Agent tab", d.activeElement === agent);
    w.__key(agent, "ArrowRight");
    T.check("ArrowRight moves on to Settings", d.activeElement === mind, d.activeElement && d.activeElement.id);
    w.__key(mind, "ArrowRight");
    T.check("ArrowRight from the last visible tab wraps to Hub, past the hidden one", d.activeElement === hub, d.activeElement && d.activeElement.id);
    w.__key(hub, " ");
    T.check("Space switches back to Hub", hub.classList.contains("on") && !$("view-hub").hidden && hub.getAttribute("aria-selected") === "true");
    T.check("the Tab stop follows the active tab", hub.tabIndex === 0 && agent.tabIndex === -1 && mind.tabIndex === -1);
    w.__key(hub, "End");
    T.check("End goes to the last visible tab", d.activeElement === mind, d.activeElement && d.activeElement.id);
    w.__key(mind, "Home");
    T.check("Home goes to the first", d.activeElement === hub);
    // review: the auto-repeat tail of a held key is the same press
    w.__key(hub, "ArrowRight");
    const rep = w.__key(agent, "Enter", { repeat: true });
    T.check("an auto-repeated Enter does not switch views", hub.classList.contains("on") && rep.defaultPrevented);
  });

  await scenario("Settings from the keyboard", async function () {
    const hub = $("tab-hub"), mind = $("tab-mind");
    hub.focus(); w.__key(hub, "End");
    const ev = w.__key(d.activeElement, "Enter"); await settle(w);
    T.check("Enter on the Settings tab opens Settings", !$("view-mind").hidden && $("view-hub").hidden && ev.defaultPrevented);
    T.check("...and it is the selected page", mind.getAttribute("aria-selected") === "true" && mind.classList.contains("on") && hub.getAttribute("aria-selected") === "false");
    T.check("...with the focus still on the tab", d.activeElement === mind);
    const stops = Array.from(d.querySelectorAll(".set-item")).filter(function (b) { return b.tabIndex === 0; });
    T.check("the section list is one Tab stop, on the section shown", stops.length === 1 && stops[0].getAttribute("aria-selected") === "true", stops.map(function (b) { return b.dataset.sec; }));
    w.__key(mind, "Home"); w.__key(d.activeElement, "Enter"); await settle(w);
    T.check("leaving Settings clears it", $("view-mind").hidden && mind.getAttribute("aria-selected") === "false" && hub.getAttribute("aria-selected") === "true");
    T.check("no second way in is left over", !$("prefs-btn") && !$("prefs-menu") && !d.querySelector("header [aria-haspopup='menu'][title^='Preferences']"));
  });

  await scenario("theme and Reduce motion", async function () {
    w.__run("setView('mind')"); w.settingsShow("appearance"); await settle(w, 14);
    const root = d.documentElement, group = d.querySelector("#set-row-theme [role=radiogroup]"), reduce = $("set-reduce-tog");
    const radios = Array.from(group.querySelectorAll("[role=radio]"));
    const on = function () { return radios.filter(function (x) { return x.getAttribute("aria-checked") === "true"; }).map(function (x) { return x.textContent.trim(); }).join(); };
    T.check("the theme choices are one named radio group: Light, Dark, Auto", group.getAttribute("aria-label") === "Theme" &&
      radios.map(function (x) { return x.textContent.trim(); }).join() === "Light,Dark,Auto");
    T.check("exactly one is checked, and it is the group's one Tab stop", on().split(",").length === 1 && on() !== "" &&
      radios.filter(function (x) { return x.tabIndex === 0; }).length === 1 && radios.find(function (x) { return x.tabIndex === 0; }).getAttribute("aria-checked") === "true", on());
    radios[0].focus();
    w.__key(radios[0], "Enter");
    T.check("Enter picks a theme", root.getAttribute("data-theme") === "light" && on() === "Light");
    w.__key(d.activeElement, "ArrowRight");
    T.check("ArrowRight moves between the choices", d.activeElement === radios[1] && root.getAttribute("data-theme") === "dark" && on() === "Dark");
    w.__key(d.activeElement, "ArrowDown");
    T.check("Auto follows macOS: no palette is named, and it is remembered", d.activeElement === radios[2] && !root.hasAttribute("data-theme") && w.localStorage.getItem("hermes_theme") === "auto" && on() === "Auto");
    w.__key(d.activeElement, "ArrowLeft");
    const sp0 = w.__key(radios[0], " ");
    T.check("Space picks one too, without scrolling the page", root.getAttribute("data-theme") === "light" && sp0.defaultPrevented);
    w.__key(radios[2], " ");
    T.check("the glyphs are line glyphs (nothing filled)",
      !Array.from(group.querySelectorAll("svg, svg *")).some(function (x) { const f = x.getAttribute("fill"); return f && f !== "none"; }));

    T.check("Reduce motion is a named switch that says its state, and a Tab stop",
      reduce.getAttribute("role") === "switch" && reduce.getAttribute("aria-label") === "Reduce motion" && reduce.getAttribute("aria-checked") === "false" && reduce.tabIndex === 0);
    reduce.focus();
    const sp = w.__key(reduce, " ");
    T.check("Space toggles Reduce motion", root.hasAttribute("data-reduce") && reduce.getAttribute("aria-checked") === "true" && w.localStorage.getItem("hermes_reduce") === "1");
    T.check("Space does not scroll the page", sp.defaultPrevented);
    w.__key(reduce, " ");
    T.check("...and back", !root.hasAttribute("data-reduce") && reduce.getAttribute("aria-checked") === "false");
    w.__key(reduce, "Enter");
    T.check("Enter does the same", root.hasAttribute("data-reduce")); w.__key(reduce, "Enter");
    // review: a held Space flipped the whole page's motion on and off with
    // every auto-repeat
    const held = w.__key(reduce, " ", { repeat: true });
    T.check("an auto-repeated Space does not flip Reduce motion again", !root.hasAttribute("data-reduce") && held.defaultPrevented);
    T.check("Pause / Resume is not offered here as well", !/Pause agent|Resume agent/.test($("sec-appearance").textContent));
  });

  await scenario("applied before Settings is opened", async function () {
    const w2 = await bootDashboard({ aux: AUX, before: function (x) { x.localStorage.setItem("hermes_reduce", "1"); x.localStorage.setItem("hermes_theme", "dark"); } });
    const r = w2.document.documentElement;
    T.check("the stored theme and Reduce motion are on the page at load", r.getAttribute("data-theme") === "dark" && r.hasAttribute("data-reduce"));
    w2.__run("setView('mind')"); w2.settingsShow("appearance"); await settle(w2, 14);
    T.check("...and the rows show them", w2.document.getElementById("set-reduce-tog").getAttribute("aria-checked") === "true" &&
      w2.document.querySelector("#set-row-theme [aria-checked=true]").textContent.trim() === "Dark");
  });

  T.check("no handler threw", w.__errors.length === 0, w.__errors.map(String));
  T.done();
})().catch(function (e) { console.log("FAIL crashed: " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
