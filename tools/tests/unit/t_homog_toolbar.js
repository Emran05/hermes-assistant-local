// Homogeneity pass (2026-12-21) — the app's one column and the Hub's strip.
// The sidebar is one shape in every view (toggle | Hub, Agent, Settings | the
// page's list | the model row); the Hub's Customize / Add widget live in the
// Hub's own page strip, where the Customize toggle reads "Done" and is the
// strip's one primary while editing, a hint says how to edit, and Esc leaves
// the mode when nothing else claims the key. The model row's title names the
// model, its state and whether Claude escalation is on.
//
// The REAL index.html (+ aux_prefs.js, aux_agent.js) in the mini DOM
// (_a11y_dom.js); no dashboard, no model.
"use strict";
const { bootDashboard, computedValue, DEFAULT_MODELS, harness } = require("./_a11y_dom.js");
const T = harness();
async function scenario(name, fn) {
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 3).join(" | ")); }
}

(async function main() {
  console.log("homogeneity pass: the sidebar, the Hub's strip, the model row's title");

  await scenario("the sidebar's shape", async function () {
    const w = await bootDashboard({ aux: ["aux_prefs.js", "aux_agent.js"] });
    const d = w.document, $ = function (id) { return d.getElementById(id); };
    const header = d.querySelector("header");
    T.check("#hubctl is no longer in the header", !header.contains($("hubctl")));
    T.check("#hubctl is the first child of #view-hub", $("view-hub").firstElementChild === $("hubctl"));
    T.check("...holding Add widget then the Customize toggle (the toggle trails)",
      [...$("hubctl").querySelectorAll("button")].map(function (b) { return b.id; }).join() === "add-widget,edit-toggle");
    T.check("Add widget says so, and is the row's default button (not a primary)",
      $("add-widget").textContent.trim() === "Add widget" && !$("add-widget").classList.contains("primary"));
    // top to bottom: the window buttons' own row (empty: the button that shows
    // and hides the sidebar stands there but is not part of it, t_side_shell.js),
    // the pages, the page's own list, the model row
    const kids = [...header.children].filter(function (x) { return x.tagName !== "STYLE" && !x.hidden; });
    T.check("top to bottom: the window buttons' row, the pages, the page's list, the model row — and nothing else",
      kids.length === 4 && kids[0].className === "side-top" && !kids[0].children.length && ["#tab-hub", "#agent-side", "#model-pill"].every(function (s, i) { return !!kids[i + 1].querySelector(s); }),
      kids.map(function (x) { return x.className || x.tagName; }));
    T.check("the pages are Hub, Agent, Settings, in that order",
      [...header.querySelectorAll(".seg [role=tab]")].filter(function (b) { return (computedValue(w, b, "display") || {}).value !== "none"; })
        .map(function (b) { return b.id; }).join() === "tab-hub,tab-agent,tab-mind");
    T.check("no date, no gear and no context chip in it", !header.querySelector("#tc-date,#prefs-btn,#prefs-menu,#ctx-chip"));
    T.check("no /api/topbar request", !w.__fetches.some(function (f) { return f.url.split("?")[0] === "/api/topbar"; }));
    w.__run("setView('mind')");
    T.check("in Settings #hubctl keeps its display toggle (none)", $("hubctl").style.display === "none");
    w.__run("setView('hub')");
    T.check("...and is shown again on the Hub", $("hubctl").style.display !== "none");
    T.check("no handler threw", w.__errors.length === 0, w.__errors.map(String));
  });

  await scenario("Customize: Done in place, hint, Esc", async function () {
    const w = await bootDashboard();
    const d = w.document, $ = function (id) { return d.getElementById(id); };
    const b = $("edit-toggle"), row = $("hubctl"), lbl = function () { return b.querySelector(".lbl").textContent; };
    T.check("at rest the toggle reads Customize, quiet (ghost), not pressed",
      lbl() === "Customize" && b.classList.contains("ghost") && !b.classList.contains("primary") && b.getAttribute("aria-pressed") === "false");
    T.check("at rest the row is not in edit mode (no hint shown)", !row.classList.contains("editing"));
    b.click(); await w.__tick();
    T.check("editing: the toggle reads Done and is the row's one primary",
      lbl() === "Done" && b.classList.contains("primary") && !b.classList.contains("ghost") &&
      row.querySelectorAll(".primary").length === 1, [lbl(), b.className]);
    T.check("editing: aria-pressed stays the state", b.getAttribute("aria-pressed") === "true");
    T.check("editing: the strip carries the edit state (the hint)", row.classList.contains("editing") &&
      /Drag or Alt\+arrow to move · × to remove/.test($("hubctl-hint").textContent));
    const v = function (el, p) { return (computedValue(w, el, p) || {}).value; };
    T.check("the strip stays put on its own opaque surface, editing or not",
      row.classList.contains("pstrip") && v(row, "position") === "sticky" && v(row, "top") === "0" && v(row, "background") === "var(--glass)" &&
      v(row, "height") === "var(--strip-h)", [v(row, "position"), v(row, "top"), v(row, "background")]);
    T.check("...and covers the scroller's own 2px at its right, where a card's ring would show",
      v(row, "margin-right") === "-2px" && v($("view-hub"), "padding-right") === "2px");
    // Esc with focus on a card's area (the Hub itself) leaves Customize
    b.focus();
    const ev = w.__key(b, "Escape"); await w.__tick();
    T.check("Esc leaves Customize when nothing else claims it", !w.__run("hubEditing") && lbl() === "Customize" &&
      b.getAttribute("aria-pressed") === "false" && ev.defaultPrevented);
    // an open Widget Center takes Esc first, and Customize stays on
    b.click(); await w.__tick();
    $("add-widget").click(); await w.__tick(); await w.__tick();
    w.__key(d.activeElement, "Escape"); await w.__tick();
    T.check("with the Widget Center open, Esc closes it and Customize stays on",
      $("wcenter").hidden && w.__run("hubEditing") === true);
    // Esc from outside the Hub (the sidebar) is not the Hub's
    $("model-pill").focus();
    w.__key($("model-pill"), "Escape"); await w.__tick();
    T.check("Esc from the sidebar does not leave Customize", w.__run("hubEditing") === true);
    b.click(); await w.__tick();
    T.check("the toggle itself still leaves it", w.__run("hubEditing") === false && lbl() === "Customize");
    T.check("no handler threw", w.__errors.length === 0, w.__errors.map(String));
  });

  await scenario("the Widget Center subtitle", async function () {
    const w = await bootDashboard();
    const s = w.document.querySelector("#wcenter .mh-sub");
    T.check("it reads 'Add widgets to the Hub'", s && s.textContent === "Add widgets to the Hub", s && s.textContent);
  });

  await scenario("the model row's title", async function () {
    const r = JSON.parse(JSON.stringify(DEFAULT_MODELS));
    const w = await bootDashboard({ routes: { "/api/models": r, "/api/claude/escalate": { ok: true, enabled: false } } });
    const d = w.document, pill = d.getElementById("model-pill");
    await w.__run("loadModels()"); await w.__tick(); await w.__tick();
    const act = r.models.find(function (m) { return m.active; });
    T.check("it names the model in use", pill.title.indexOf(act.label) === 0, pill.title);
    T.check("...says Claude escalation is off, as #mm-esc does",
      /Claude escalation off/.test(pill.title) && /Claude escalation: off/.test(d.getElementById("mm-esc").textContent), pill.title);
    w.__run("claudeEscalation=true;escBroadcast()"); await w.__tick();
    T.check("...and follows the switch", /Claude escalation on/.test(pill.title), pill.title);
    d.getElementById("p-model").className = "pdot paused"; await w.__tick();
    T.check("...and the state on the bead, whoever set it", /· Paused ·/.test(pill.title), pill.title);
    d.getElementById("p-model").className = "pdot busy"; await w.__tick();
    T.check("...working", /· Working ·/.test(pill.title), pill.title);
    // no switch on this backend: the title says nothing about escalation
    const w2 = await bootDashboard({ routes: { "/api/models": r, "/api/claude/escalate": { ok: true }, "/api/claude/autoroute": {} } });
    await w2.__run("loadModels()"); await w2.__tick(); await w2.__tick();
    const t2 = w2.document.getElementById("model-pill").title;
    T.check("with no escalation switch the title leaves it out", !/escalation/i.test(t2) && t2.indexOf(act.label) === 0, t2);
  });

  T.done();
})().catch(function (e) { console.log("FAIL crashed: " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
