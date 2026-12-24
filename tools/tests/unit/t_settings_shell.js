// Settings round 2026-12-21, key "shell" — the Settings rail, its search, the
// Pause row, Claude Bridge, Overview's Connections row and Data & Sources.
//
//   memory-4   a switch that did change said "nothing changed", and a refusal
//              was called unreachable
//   memory-5   with the switch on, the card promised a routing that auto_route's
//              mode decides (and that is off by default)
//   memory-17  "Agent is running" was drawn before anything was read
//   system-10  "Could not read the state" had the solid dot that means awake
//   (the Pause row now has no dot and no words for a healthy state: the model
//   row right under it says the state, once)
//   system-0   the selection fill stayed behind when the window changed size
//   system-7   words the panels hold (backup, usage...) found nothing
//   system-8   an Appearance hit opened the panel, not its row
//   system-9   the search results were clipped by the list they opened over
//   world-0    Data & Sources kept "Could not read" after the data arrived
//              ...and a double click on its Retry opened the Edit that moved up
//   world-6    the Connections row opened a card that says nothing of its warning
//   also-1     Connections: Google, GitHub, Apple apps, then Data & Network
//   sidebar    the list lives in the app's sidebar: there at the first paint;
//              with it closed, "/" and the strip's own title bring it back, over
//              the page in a narrow window, where a pick puts it away again; a
//              panel's strip is sticky and a jump lands below it
//
// The REAL index.html and aux_*.js run on the mini DOM.
"use strict";
const { bootDashboard, computedValue, harness, DEFAULT_MODELS } = require("./_a11y_dom.js");
const T = harness("settings shell");
const settle = async (w, n) => { for (let i = 0; i < (n || 8); i++) await w.__tick(); };
const fail = (status, error) => ({ __status: status, body: { ok: false, error: error } });
const later = () => { let go; const p = new Promise((r) => { go = r; }); p.go = go; return p; };
const models = (o) => Object.assign(JSON.parse(JSON.stringify(DEFAULT_MODELS)), o);
const SHELL = ["aux_settings_shell.js"];
// a window n CSS px wide (none of the mini DOM's media queries match by default: a narrow one)
const px = (n) => (q) => { const m = /min-width:\s*(\d+)px/.exec(q); return !!m && n >= +m[1]; };
const HUB = { widgets: { markets: { meta: { title: "Markets", icon: "chart", size: "wide", cat: "finance" }, data: { quotes: [{ symbol: "AAPL" }, { symbol: "NVDA" }] } } }, order: ["markets"], stamp: "9:00 AM" };

async function scenario(name, fn) {
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}

(async function main() {
  // ---- memory-4, memory-5 ---------------------------------------------------
  await scenario("bridge", async () => {
    const now = { on: true, mode: "off", post: null, stored: true };
    const w = await bootDashboard({ aux: SHELL, routes: {
      "/api/claude/escalate": (u, i) => {
        if (i && i.method === "POST") { if (now.stored) now.on = JSON.parse(i.body).enabled === true; return now.post || { ok: true, enabled: now.on }; }
        return { ok: true, enabled: now.on };
      },
      "/api/claude/autoroute": () => now.mode === null ? fail(500, "not available") : { ok: true, mode: now.mode, claude_escalation: now.on } } });
    const d = w.document, sub = () => d.getElementById("set-esc-sub").textContent, err = () => d.getElementById("set-esc-err").textContent;
    const reads = () => w.__fetches.filter((f) => /claude\/autoroute/.test(f.url)).length;
    w.__run("setView('mind')"); await settle(w);
    T.check("bridge: the mode is read only where it is shown", reads() === 0, reads());
    w.settingsShow("bridge"); await settle(w);
    T.check("bridge: mode off, nothing is said to be sent by itself", /^A question goes to Claude only when you send it/.test(sub()) && !/automatic/i.test(sub()), sub());
    w.settingsShow("overview"); now.mode = "suggest"; w.settingsShow("bridge"); await settle(w);
    T.check("bridge: mode suggest, hard questions are marked and not sent", /marked, not sent/.test(sub()), sub());
    w.settingsShow("overview"); now.mode = "auto"; w.settingsShow("bridge"); await settle(w);
    T.check("bridge: mode auto, and only then, hard questions go by themselves", /^Hard questions in chat go to Claude automatically/.test(sub()), sub());
    w.settingsShow("overview"); now.mode = null; w.settingsShow("bridge"); await settle(w);
    T.check("bridge: a mode that could not be read claims no routing", !!sub() && !/hard question|automatic|only when/i.test(sub()), sub());
    const panel = w.SETTINGS_PANELS.filter((p) => p.id === "sec-bridge")[0].sub;
    T.check("bridge: the subtitle promises no routing either", !/hard question/i.test(panel), panel);

    const tog = d.getElementById("set-esc-tog");
    now.mode = "off"; now.post = { __reject: "connection lost" };
    w.__click(tog); await settle(w);
    T.check("bridge: a write that landed with its answer lost shows no error", tog.getAttribute("aria-checked") === "false" && err() === "", [tog.getAttribute("aria-checked"), err()]);
    T.check("bridge: the off sentence promises no routing", /^Local model only/.test(sub()) && !/hard question/i.test(sub()), sub());
    now.stored = false; now.post = fail(500, "PermissionError: [Errno 13]");
    w.__click(tog); await settle(w);
    T.check("bridge: a refusal says it was not saved, without the exception", tog.getAttribute("aria-checked") === "false" && /^Not saved: /.test(err()) && !/reach|Error/.test(err()), err());
    const real = w.setClaudeEscalation;
    w.setClaudeEscalation = Object.assign(async () => false, { why: "the dashboard did not answer" });
    w.__click(tog); await settle(w);
    T.check("bridge: the reason the page kept is the one shown", err() === "Not saved: the dashboard did not answer", err());
    w.setClaudeEscalation = Object.assign(async () => false, { why: "not available" });
    w.__click(tog); await settle(w);
    T.check("bridge: \"not available\" is said in words", err() === "Not saved: the dashboard hit an error", err());
    now.stored = true; now.post = null; w.setClaudeEscalation = real;
    w.__click(tog); await settle(w);
    T.check("bridge: turned on here, the sentence for the mode follows", /^A question goes to Claude only/.test(sub()) && err() === "", [sub(), err()]);
    T.check("bridge: no page error", w.__errors.length === 0, w.__errors.map(String));
  });

  // ---- memory-17, system-10 -------------------------------------------------
  await scenario("pause row", async () => {
    const wait = later(), now = { models: () => wait };
    const w = await bootDashboard({ aux: SHELL, routes: { "/api/models": () => now.models() } });
    const d = w.document, kill = d.getElementById("set-kill"), cap = () => d.getElementById("set-killcap").textContent;
    w.__run("setView('mind')"); await settle(w);
    T.check("pause row: nothing read yet, and it claims no state", cap() === "" && !/running|awake|paused/i.test(kill.textContent) && !kill.classList.contains("paused"), [kill.textContent, kill.className]);
    T.check("pause row: it draws no state dot of its own", !kill.querySelector(".pdot,[class*=dot]"));
    wait.go(JSON.parse(JSON.stringify(DEFAULT_MODELS))); await settle(w); w.__run("loadModels()"); await settle(w);
    T.check("pause row: awake, it is the control alone, and the row under it says Awake", kill.textContent.trim() === "Pause agent" && cap() === "" && d.getElementById("p-model-t").textContent === "Awake", [kill.textContent, d.getElementById("p-model-t").textContent]);
    T.check("pause row: ...a real control: a named Tab stop", kill.getAttribute("role") === "button" && kill.tabIndex === 0 && /^Pause the agent/.test(kill.title));
    now.models = () => models({ paused: true });
    w.__run("loadModels()"); await settle(w, 14);
    T.check("pause row: paused from the model menu, it offers Resume without waiting for the next poll", kill.textContent.trim() === "Resume agent" && kill.classList.contains("paused"), kill.textContent);
  });
  await scenario("pause row, failed", async () => {
    const w = await bootDashboard({ aux: SHELL, routes: { "/api/models": fail(500, "boom") } });
    const d = w.document, kill = d.getElementById("set-kill");
    w.__run("setView('mind')"); await settle(w);
    T.check("pause row: a state that could not be read says so", d.getElementById("set-killcap").textContent === "Could not read the state" && kill.contains(d.getElementById("set-killcap")) && !kill.classList.contains("paused"),
      [d.getElementById("set-killcap").textContent, kill.title, kill.className]);
  });

  // ---- the list in the sidebar ------------------------------------------------
  await scenario("sidebar", async () => {
    // as the browser runs it: the script, before DOMContentLoaded
    const src = require("fs").readFileSync(require("path").join(process.env.HERMES_REPO || require("path").resolve(__dirname, "..", "..", ".."), "dashboard", "aux_settings_shell.js"), "utf8");
    const early = async (hash) => {
      const w = await bootDashboard({ before: (x) => { x.localStorage.setItem("hermes_view", "mind"); if (hash) x.location.hash = hash; } });
      Object.defineProperty(w.document, "readyState", { value: "loading", configurable: true });
      w.__run(src, "aux_settings_shell.js"); return w;
    };
    let w = await early(), d = w.document;
    const rows = () => Array.from(d.querySelectorAll("#side-slot>#set-rail .set-item"));
    T.check("sidebar: the list is there before the page has finished loading", rows().length === 14 && w.SETTINGS_PANELS.length === 14, rows().length);
    T.check("sidebar: ...on Overview, the panel under it too", rows()[0].classList.contains("on") && !d.getElementById("sec-overview").hidden);
    w = await early("#settings/system@mind-extra-config"); d = w.document;
    const open = Array.from(d.querySelectorAll(".set-panel")).filter((p) => !p.hidden).map((p) => p.id);
    T.check("sidebar: a link into Settings never shows another section first", open.join() === "sec-system" && d.querySelector(".set-item.on").dataset.sec === "sec-system" && d.querySelector(".set-item[tabindex='0']").dataset.sec === "sec-system", open);
    w = await early("#settings/nosuch"); d = w.document;
    T.check("sidebar: a link to a section nobody knows is Overview", !d.getElementById("sec-overview").hidden && w.__errors.length === 0);

    w = await bootDashboard({ aux: SHELL, media: px(1440) }); d = w.document;
    w.__run("setView('mind')"); await settle(w, 14);
    const css = (el, p) => { const v = computedValue(w, el, p, null, { width: 1440 }); return v ? v.value : ""; };
    const root = d.documentElement, search = d.getElementById("set-search"), rail = d.getElementById("set-rail");
    T.check("sidebar: one list, and none in the page", d.querySelectorAll("#set-rail").length === 1 && !d.getElementById("view-mind").contains(rail));
    w.settingsRelocate(); await settle(w);
    T.check("sidebar: moving the cards leaves it alone", rail.parentNode.id === "side-slot" && rows().length === 14);
    const list = () => d.querySelector(".set-panel:not([hidden]) .set-list");
    T.check("sidebar: open, the strip's title is a title and no more", root.getAttribute("data-side") === "open" && css(list(), "display") === "none");

    search.focus(); search.value = "theme"; search.dispatchEvent(new w.Event("input", { bubbles: true }));
    w.hermesSide.toggle(); await settle(w);
    T.check("sidebar: closed, the results go with it, and the focus to its button", d.getElementById("set-hits").hidden && d.activeElement === d.getElementById("side-toggle"), d.activeElement && d.activeElement.id);
    T.check("sidebar: ...the strip names the section and is a way to the others", css(list(), "display") === "flex" && list().tagName === "BUTTON" && list().getAttribute("aria-label") === "All sections" && list().parentNode === list().closest(".pstrip").querySelector("h2").parentNode);
    T.check("sidebar: ...beside the sidebar's button, where the other pages' titles stand, however wide the page is", css(list().closest(".pstrip"), "padding-left") === "var(--strip-room)", css(list().closest(".pstrip"), "padding-left"));
    list().focus(); w.__click(list()); await settle(w);
    T.check("sidebar: pressed, the list is back with the section on screen in focus", root.getAttribute("data-side") === "open" && d.activeElement === d.querySelector(".set-item.on"), [root.getAttribute("data-side"), d.activeElement && d.activeElement.className]);
    w.hermesSide.toggle(); await settle(w);
    d.activeElement.blur();
    const ev = w.__key(d.body, "/"); await settle(w);
    T.check("sidebar: / opens it and goes to the search", root.getAttribute("data-side") === "open" && d.activeElement === search && ev.defaultPrevented, [root.getAttribute("data-side"), d.activeElement && d.activeElement.id]);
    search.blur(); w.__key(d.body, "/");
    T.check("sidebar: / with it open only moves the focus", root.getAttribute("data-side") === "open" && d.activeElement === search);
    search.blur();
    const sheet = d.createElement("div"); sheet.setAttribute("aria-modal", "true"); d.body.appendChild(sheet);
    const under = w.__key(d.body, "/");
    T.check("sidebar: / behind a modal sheet is not ours", d.activeElement !== search && !under.defaultPrevented);
    sheet.remove();
    const glab = (h) => { const v = computedValue(w, d.querySelector(".set-glab"), "visibility", null, { width: 1440, height: h }); return v ? v.value : "visible"; };
    T.check("sidebar: a window too short for the rows and the group labels keeps the rows", glab(900) === "visible" && glab(897) === "visible" && glab(896) === "hidden" && glab(738) === "hidden", [glab(900), glab(897), glab(896), glab(738)]);
    // and with what is left every row shows: the list has the window's height less 305 for what stands
    // over and under it (301 and 297 below 929 and 777), measured in a browser, where browser/t_side_real.js looks too
    const tall = (h) => {
      const v = (el, p) => { const c = computedValue(w, el, p, null, { width: 1440, height: h }); return c ? parseFloat(c.value) || 0 : 0; };
      let sum = 0;
      Array.from(d.querySelectorAll("#set-nav>*")).forEach((el) => {
        if (el.classList.contains("set-item")) sum += v(el, "height") + (el.previousElementSibling && el.previousElementSibling.classList.contains("set-item") ? v(el, "margin-top") : 0);
        else if (el.classList.contains("set-glab")) sum += v(el, "height") || v(el, "padding-top") + 16 + v(el, "padding-bottom");
      });
      return sum;
    };
    const over = [1100, 1009, 1008, 929, 928, 900, 897, 896, 777, 776, 738].map((h) => [h, tall(h), h - (h > 928 ? 305 : h > 776 ? 301 : 297)]).filter((x) => x[1] > x[2] || x[1] < 400);
    T.check("sidebar: all 14 rows have room from 738px up", rows().length === 14 && over.length === 0, over);
    w.__run("setView('hub')"); await settle(w);
    const was = root.getAttribute("data-side"); w.__key(d.body, "/");
    T.check("sidebar: / on another page is not ours", root.getAttribute("data-side") === was && d.activeElement !== search);
    T.check("sidebar: no page error", w.__errors.length === 0, w.__errors.map(String));
  });
  await scenario("sidebar, narrow", async () => {
    const w = await bootDashboard({ aux: SHELL, media: px(900) }), d = w.document, root = d.documentElement, search = d.getElementById("set-search");
    const side = () => root.getAttribute("data-side"), sec = () => d.querySelector(".set-panel:not([hidden])").id, list = () => d.querySelector("#" + sec() + " .set-list");
    w.__run("setView('mind')"); await settle(w, 14);
    T.check("narrow: Settings opens on its page, without the list", side() === "closed" && sec() === "sec-overview");
    list().focus(); w.__click(list()); await settle(w);
    T.check("narrow: the title brings the list up over it, on the section on screen", side() === "over" && d.activeElement === d.querySelector(".set-item.on"), [side(), d.activeElement && d.activeElement.className]);
    w.__key(d.activeElement, "Escape"); await settle(w);
    T.check("narrow: Esc puts it away, and the focus back on the title", side() === "closed" && d.activeElement === list(), [side(), d.activeElement && d.activeElement.className]);
    w.__click(list()); await settle(w);
    w.__click(d.querySelector('.set-item[data-sec="sec-models"]')); await settle(w);
    T.check("narrow: a section is a pick: shown, and the list is gone", side() === "closed" && sec() === "sec-models", [side(), sec()]);
    T.check("narrow: ...with the focus on something that is there", !!d.activeElement && d.activeElement !== d.body && !d.activeElement.closest("[hidden]") && !d.getElementById("side").contains(d.activeElement), d.activeElement && (d.activeElement.id || d.activeElement.className));
    w.__click(list()); await settle(w); w.__click(d.querySelector('.set-item[data-sec="sec-models"]')); await settle(w);
    T.check("narrow: the section on screen is one too", side() === "closed" && sec() === "sec-models");
    d.activeElement.blur(); w.__key(d.body, "/"); await settle(w);
    T.check("narrow: / brings it up on the search", side() === "over" && d.activeElement === search);
    search.value = "theme"; search.dispatchEvent(new w.Event("input", { bubbles: true }));
    w.__key(search, "Escape"); await settle(w);
    T.check("narrow: Esc closes the results first", side() === "over" && d.getElementById("set-hits").hidden && d.activeElement === search, side());
    w.__key(search, "Escape"); await settle(w);
    T.check("narrow: ...then the sidebar", side() === "closed", side());
    w.__key(d.body, "/"); await settle(w); search.value = "theme"; search.dispatchEvent(new w.Event("input", { bubbles: true })); w.__key(search, "Enter"); await settle(w);
    T.check("narrow: a result is a pick", side() === "closed" && sec() === "sec-appearance", [side(), sec()]);
    T.check("narrow: no page error", w.__errors.length === 0, w.__errors.map(String));
  });
  await scenario("pause refused, closed", async () => {
    let slow = null;
    const w = await bootDashboard({ aux: SHELL, media: px(1440), before: (x) => { delete x.toast; }, routes: { "/api/agent/pause": async () => { if (slow) await slow; return { ok: false, error: "bootout failed" }; } } });
    const d = w.document, kill = d.getElementById("set-kill");
    w.__run("setView('mind')"); await settle(w);
    const shown = () => d.getElementById("toast").textContent;
    const press = async () => { w.__click(kill); await settle(w); };
    await press(); const open = shown();
    T.check("pause refused: open, the row says why and nothing else repeats it", /Not paused: bootout failed/.test(d.getElementById("set-killcap").textContent) && !/bootout/.test(open), [d.getElementById("set-killcap").textContent, open]);
    slow = later(); w.__click(kill); await settle(w); w.hermesSide.toggle(); slow.go(); await settle(w);
    T.check("pause refused: the sidebar closed meanwhile and the row with it, so a toast says it", /Not paused: bootout failed/.test(shown()), [shown(), d.getElementById("set-killcap").textContent]);
  });
  await scenario("strip", async () => {
    const w = await bootDashboard({ aux: SHELL }), d = w.document;
    w.__run("setView('mind')"); await settle(w, 14);
    const heads = Array.from(d.querySelectorAll("#set-panels>.set-panel>.set-head"));
    T.check("strip: every section's first row is the page strip, with its title, its line and its actions",
      heads.length === 14 && heads.every((h) => h.classList.contains("pstrip") && h === h.parentNode.firstElementChild && h.querySelector("h2") && h.querySelector(".set-sub").textContent && h.querySelector(":scope>[data-set-hact]")), heads.length);
    T.check("strip: a line that is cut short is whole in its title", heads.every((h) => { const s = h.querySelector(".set-sub"); return s.title === s.textContent; }));
    const view = d.getElementById("view-mind"), go = [];
    view.scrollTo = (o) => { go.push(o.top); view.scrollTop = o.top; };
    w.settingsShow("system"); await settle(w);
    const head = d.querySelector("#sec-system>.set-head"); head.__rect = { left: 0, top: 0, width: 900, height: 40 };
    view.__rect = { left: 0, top: 0, width: 900, height: 600 };
    const card = d.createElement("section"); card.id = "mind-extra-strip"; card.className = "card"; card.__rect = { left: 0, top: 900, width: 600, height: 300 };
    d.querySelector("#sec-system .set-body").appendChild(card);
    w.settingsShow("system", "mind-extra-strip"); await settle(w);
    T.check("strip: a jump to a card stops with the card just below the strip", go.length > 0 && go[go.length - 1] === 900 - 40 - 12, go);
  });

  // ---- system-0, system-7, system-8, system-9, also-1 -----------------------
  await scenario("rail", async () => {
    const w = await bootDashboard({ aux: ["aux_prefs.js", "aux_settings_shell.js"] });
    const d = w.document, nav = d.getElementById("set-nav");
    w.__run("setView('mind')"); await settle(w); w.settingsShow("system"); await settle(w);
    const ind = nav.querySelector(".set-ind"), item = nav.querySelector('.set-item[data-sec="sec-system"]');
    const ros = (w.__ros || []).filter((r) => (r.t || []).indexOf(nav) >= 0);
    const move = (top) => { item.__rect = { left: 0, top: top, width: 200, height: 32 }; ros.forEach((r) => r.cb([], r)); };
    move(640); const a = String(ind.style.cssText || "") + ind.style.transform + ind.style.top;
    move(590); const b = String(ind.style.cssText || "") + ind.style.transform + ind.style.top;
    T.check("rail: the selection fill follows its row when the window changes the list", ros.length > 0 && /640/.test(a) && /590/.test(b), [ros.length, a, b]);
    // on the Hub and the Agent page the list is not drawn and has no size
    item.__rect = { left: 0, top: 0, width: 0, height: 0 }; ros.forEach((r) => r.cb([], r));
    T.check("rail: ...and is not placed while the list is not shown", !ind.classList.contains("show") && /590/.test(ind.style.transform), ind.style.cssText);
    item.__rect = { left: 0, top: 424, width: 200, height: 32 }; w.hermesSide.toggle();
    T.check("rail: opening or closing the sidebar moves the fill with its row, at once", ind.classList.contains("show") && /424px/.test(ind.style.transform) && !(ind.__anims || []).some((x) => x.playState === "running"), ind.style.cssText);
    w.hermesSide.toggle(); move(590);

    const s = d.getElementById("set-search");
    const hits = (q) => { s.value = q; s.dispatchEvent(new w.Event("input", { bubbles: true })); return Array.from(d.querySelectorAll(".set-hit")).map((h) => h.textContent); };
    const want = { backup: "System & Data", logs: "System & Data", services: "System & Data", restore: "System & Data", usage: "Insights", "memory ceiling": "Models", "prompt budget": "Models", evals: "Models", "hugging face": "Models", microphone: "Dictation", "agent & models": "Models", light: "Appearance & Layout", customize: "Appearance & Layout" };
    const miss = Object.keys(want).filter((q) => !hits(q).some((t) => t.indexOf(want[q]) >= 0));
    T.check("search: words for what a panel holds find it", miss.length === 0, miss);
    T.check("search: the old Preferences menu's shortcut to quiet hours is found too", hits("quiet hours").some((t) => /Proactive/.test(t)), hits("quiet hours"));
    const land = {};
    ["theme", "reduce motion", "hub widgets"].forEach((q) => { hits(q); w.__key(s, "Enter"); land[q] = Array.from(d.querySelectorAll(".set-flash")).map((e) => e.id).join(); Array.from(d.querySelectorAll(".set-flash")).forEach((e) => e.classList.remove("set-flash")); });
    T.check("search: an Appearance hit lands on its row", land.theme === "set-row-theme" && land["reduce motion"] === "set-row-motion" && land["hub widgets"] === "set-row-widgets", land);
    // the results open over the list: nothing between them and the sidebar's
    // own list area may clip them, and that area is the room they get
    const clip = [];
    for (let n = d.getElementById("set-hits").parentNode; n && n.id !== "side-slot"; n = n.parentNode) { const v = computedValue(w, n, "overflow", null, { width: 900 }) || computedValue(w, n, "overflow-y", null, { width: 900 }); if (v && v.value !== "visible") clip.push([n.id || n.className, v.value]); }
    T.check("rail: nothing clips the search results", clip.length === 0, clip);

    const p = w.SETTINGS_PANELS.filter((x) => x.id === "sec-connections")[0];
    T.check("connections: the subtitle names the cards in their order", p.sub === "Google, GitHub, Apple apps, network access", p.sub);
  });
  // ---- the Models page and Dictation's own (2026-12-21) ------------------------
  await scenario("models and dictation", async () => {
    const EV = { ok: true, can_run: true, settings: { enabled: true, at_hour: 13, at_minute: 0, days: 1, require_ac: true, wake_if_ac: false }, history: [], results: [], last: null };
    const DC = { ok: true, running: true, install: { built: true }, status: {}, settings: { cleanup: "rules", dictionary: { teh: "the" }, app_styles: {} }, today: {}, recent: [] };
    const w = await bootDashboard({ aux: ["aux_evals.js", "aux_dictation.js", "aux_settings_shell.js"], routes: { "/api/evals": () => EV, "/api/dictation": () => DC },
      before: (win) => { delete win.toast; } });
    const d = w.document, ev = () => d.getElementById("mind-extra-evals"), fold = () => ev().querySelector(".set-fold"), chev = () => ev().querySelector(".set-chev");
    w.__run("setView('mind')"); await settle(w, 14); w.settingsShow("models"); await settle(w, 14);
    const rail = Array.from(d.querySelectorAll(".set-item"));
    const at = rail.findIndex((r) => r.getAttribute("data-sec") === "sec-dictation"), rows = rail.map((r) => r.getAttribute("data-sec"));
    T.check("dictation: a page of its own in World, after Data & Sources, with an icon like every other", rows[at - 1] === "sec-sources" && rows[at + 1] === "sec-appearance" &&
      w.SETTINGS_PANELS.filter((p) => p.id === "sec-dictation")[0].group === "World" && rail.every((r) => r.querySelector("svg.set-gly") && r.querySelector("svg.set-gly").children.length > 0), rows);
    T.check("dictation: its card is there and nowhere else", d.getElementById("mind-extra-dictation").closest(".set-panel").id === "sec-dictation" && !d.querySelector("#sec-models #mind-extra-dictation"));
    T.check("models: the strip says Models", d.querySelector("#sec-models .set-head h2").textContent === "Models" && !/Agent/.test(d.querySelector('.set-item[data-sec="sec-models"]').textContent));

    const s = d.getElementById("set-search"), type = (q) => { s.focus(); s.value = q; s.dispatchEvent(new w.Event("input", { bubbles: true })); return Array.from(d.querySelectorAll(".set-hit")); };
    const lit = () => Array.from(d.querySelectorAll(".set-flash"));
    const first = async (q) => { w.settingsShow("overview"); await settle(w, 4); lit().forEach((e) => e.classList.remove("set-flash"));
      type(q); w.__key(s, "Enter"); await settle(w, 4); return lit().map((e) => e.id || e.getAttribute("data-row")).join(); };
    const got = {}; for (const q of ["evals", "drill", "test the model", "dictionary", "cleanup"]) got[q] = await first(q);
    T.check("search: the old names go to the lines that carry them now", ["evals", "drill", "test the model"].every((q) => got[q] === "mind-extra-evals") && got.dictionary === "mind-extra-dictation" && got.cleanup === "dict-cleanup", got);
    T.check("search: Dictation is called that, whatever state it is in", type("cleanup").some((h) => /^Dictation(?!:)/.test(h.textContent)), type("cleanup").map((h) => h.textContent));

    // every line on the page can be typed as it is read, and is where Enter goes
    const names = Array.from(d.querySelectorAll("#mind-extra-dictation .set-one .set-row-label")).slice(1).map((n) => n.textContent), lost = [];
    for (const n of names) { const row = await first(n), h = lit()[0], l = h && h.querySelector(".set-row-label");
      if (!/^dict-/.test(row) || !l || l.textContent !== n) lost.push([n, row]); }
    T.check("search: each line of Dictation is found by its own name, and shown", names.length === 5 && lost.length === 0, [names, lost]);
    T.check("...a line that opens is not opened by that", !d.querySelector("#mind-extra-dictation details").open);
    // the list is one element for every search: scrolled down in the last one, a new one starts at its best match
    const box = d.getElementById("set-hits"); type("mo"); box.scrollTop = 158; type("an");
    T.check("search: a new search starts at its first result", box.scrollTop === 0 && box.querySelectorAll(".set-hit").length > 1, box.scrollTop);

    // a jump to something behind a closed chevron opens it
    w.settingsShow("overview"); await settle(w); w.settingsShow("models", "mind-extra-evals"); await settle(w);
    T.check("a jump to a card leaves its fold as it is", fold().hidden && chev().getAttribute("aria-expanded") === "false");
    ev().querySelector(".evcfg").id = "test-target";
    w.settingsShow("models", "test-target"); await settle(w);
    T.check("a jump to something in a closed fold opens it, through its own button", !fold().hidden && chev().getAttribute("aria-expanded") === "true" && w.hermesEvals.state.open === true && d.getElementById("test-target").classList.contains("set-flash"));
    w.__click(chev()); await settle(w); w.settingsRelocate(); await settle(w);
    T.check("...once: closed again by the owner, it stays closed when the cards are drawn again", fold().hidden, chev().outerHTML);
    const adv = () => d.querySelector("#mind-extra-dictation details.dcadv"); adv().querySelector('[data-add="dict"]').id = "test-target-2";
    w.settingsShow("dictation", "test-target-2"); await settle(w);
    T.check("...and so does one behind a <details>", adv().open === true);
    adv().dispatchEvent(new w.Event("toggle"));       // the browser's own, which this DOM does not send
    w.settingsShow("overview"); await settle(w); w.settingsShow("dictation"); await settle(w);
    T.check("the next visit without a target starts closed", !adv().open);
    // Dictation left Models: an address or a button from before still finds it
    w.settingsShow("overview"); await settle(w); w.settingsShow("models", "mind-extra-dictation"); await settle(w);
    T.check("a jump to a card opens the page the card is on now", !d.getElementById("sec-dictation").hidden && d.getElementById("sec-models").hidden && d.getElementById("mind-extra-dictation").classList.contains("set-flash"),
      [d.getElementById("sec-dictation").hidden, d.getElementById("sec-models").hidden]);
    T.check("...and the dictation helper's own menu asks for that page", /"\/#settings\/dictation"/.test(require("fs").readFileSync(require("path").join(process.env.HERMES_REPO || require("path").resolve(__dirname, "..", "..", ".."), "app", "dictation", "main.swift"), "utf8")));
    // "memory ceiling": the line itself when it is drawn, in a closed fold or not; else its card
    const host = d.createElement("section"); host.id = "mind-extra-advisor"; host.className = "card"; host.innerHTML = "<h2>Models on this Mac</h2>";
    d.querySelector("#sec-models .set-body").appendChild(host); w.settingsRelocate(); await settle(w);
    T.check("memory ceiling: with no such line drawn it goes to the card that holds it", (await first("memory ceiling")) === "mind-extra-advisor", w.settingsRegistry.filter((e) => /memory ceil/.test(e.keywords)));
    host.innerHTML = '<h2>Models on this Mac</h2><button type="button" aria-expanded="false" aria-controls="hf1">How this is worked out</button><div id="hf1" hidden><div data-row="memory-limit"><h3>Memory a model may use</h3></div></div>';
    const hb = host.querySelector("button"); let opened = 0;
    hb.addEventListener("click", () => { opened++; hb.setAttribute("aria-expanded", "true"); d.getElementById("hf1").hidden = false; });
    w.settingsShow("overview"); await settle(w); const hit = type("memory ceiling")[0]; w.__key(s, "Enter"); await settle(w);
    T.check("memory ceiling: ...and to the line, with its fold opened once by its own button", /^Memory a model may use/.test(hit.textContent) && opened === 1 && !d.getElementById("hf1").hidden && d.querySelector('[data-row="memory-limit"]').classList.contains("set-flash"), [hit.textContent, opened]);
    T.check("models and dictation: no page error", w.__errors.length === 0, w.__errors.map(String).slice(0, 3));
  });
  await scenario("connections order", async () => {
    const w = await bootDashboard({ aux: ["aux_onboarding.js", "aux_network.js", "aux_github.js", "aux_google.js", "aux_appleapps.js", "aux_settings_shell.js"] });
    w.__run("setView('mind')"); await settle(w, 14); w.settingsShow("connections"); await settle(w, 14);
    const ids = Array.from(w.document.querySelectorAll("#sec-connections .set-body>.card")).map((c) => c.id).filter((id) => /google|gh-line|github|appleapps|network/.test(id));
    T.check("connections: Google, GitHub's one line, Apple apps, then Data & Network", ids.join() === "mind-extra-google,set-gh-line,mind-extra-appleapps,mind-extra-network", ids);
    T.check("connections: GitHub's card itself is on its own page, and nowhere else", w.document.getElementById("mind-extra-github").closest(".set-panel").id === "sec-github");
  });

  // ---- world-6 ---------------------------------------------------------------
  await scenario("glance target", async () => {
    const w = await bootDashboard({ aux: SHELL });
    const row = (src) => (w.settingsGlanceRows(src) || []).filter((x) => x.key === "connections")[0] || {};
    const msgBad = { ok: true, available: false, reason: "Full Disk Access needed" }, msgOk = { ok: true, available: true };
    const goog = { connected: false }, ghBad = { connected: true, attention: [{ id: "hold" }] };
    const a = row({ messages: msgBad, google: goog, github: ghBad }), b = row({ messages: msgOk, google: goog, github: ghBad }), c = row({ messages: msgOk, google: goog, github: { connected: false } });
    T.check("glance: a Messages warning opens Messages", a.go === "pop:messages", a);
    T.check("glance: a GitHub warning opens GitHub, not the card that is only unconnected", b.go === "sec-github" && b.card === "mind-extra-github", b);
    T.check("glance: with nothing to fix, the first unconnected card", c.go === "sec-connections" && c.card === "mind-extra-google", c);
  });

  // ---- world-0 ----------------------------------------------------------------
  await scenario("sources, slow first hub", async () => {
    const wait = later(), w = await bootDashboard({ aux: SHELL, routes: { "/api/hub": () => wait } });
    const d = w.document, stocks = () => d.querySelector("#set-src-stocks [data-src]").textContent;
    w.__run("setView('mind')"); w.settingsShow("sources"); await settle(w, 14);
    T.check("sources: while the hub is still being read the rows say Loading…", stocks() === "Loading…" && d.getElementById("set-src-fail").hidden, stocks());
    wait.go(HUB); await settle(w, 14);
    T.check("sources: they fill in when it arrives, with the panel left open", stocks() === "AAPL, NVDA", stocks());
  });
  await scenario("sources, failed hub", async () => {
    const now = { hub: fail(503, "starting") }, w = await bootDashboard({ aux: SHELL, routes: { "/api/hub": () => now.hub } });
    const d = w.document, box = () => d.getElementById("set-src-fail"), stocks = () => d.querySelector("#set-src-stocks [data-src]").textContent;
    w.__run("setView('mind')"); w.settingsShow("sources"); await settle(w, 14);
    const say = () => box().querySelector("[role=status]").textContent, rt = box().querySelector("button");
    T.check("sources: a hub that failed is said once, with Retry", !box().hidden && say() === "Could not load the sources" && stocks() === "", [box().hidden, say(), stocks()]);
    const wait = later(); now.hub = wait; rt.focus(); w.__click(rt); await settle(w);
    T.check("sources: Retry shows it is running and keeps the focus", rt.textContent === "Retrying…" && rt.getAttribute("aria-disabled") === "true" && d.activeElement === rt, [rt.textContent, rt.getAttribute("aria-disabled")]);
    const n = w.__fetches.filter((f) => /api\/hub/.test(f.url)).length; w.__click(rt); await settle(w);
    T.check("sources: a second press while it runs asks nothing more", w.__fetches.filter((f) => /api\/hub/.test(f.url)).length === n);
    wait.go(fail(503, "starting")); await settle(w, 14);
    T.check("sources: a second failure can be retried again", rt.textContent === "Retry" && !rt.hasAttribute("aria-disabled") && !box().hidden && d.activeElement === rt, [rt.textContent, box().hidden]);
    now.hub = HUB; w.__click(rt); await settle(w, 14);
    T.check("sources: when it works the failure goes and the focus stays in the card", box().hidden && stocks() === "AAPL, NVDA" && d.activeElement && d.activeElement.getAttribute("data-pop") === "markets", [box().hidden, stocks(), d.activeElement && d.activeElement.outerHTML]);
    // the failure row is gone, so Stocks' Edit is now under the pointer
    const edit = d.querySelector("#set-src-stocks [data-pop]"), pop = d.getElementById("wpop");
    w.__click(edit, { detail: 2 }); await settle(w);
    T.check("sources: the second click of a double click on Retry opens nothing", pop.hidden === true, pop.textContent.slice(0, 80));
    w.__click(edit); await settle(w);
    const one = !pop.hidden; w.__run("closePop()"); await new Promise((r) => setTimeout(r, 250)); await settle(w);
    w.__click(edit, { detail: 0 }); await settle(w);
    T.check("sources: one click, or a key, still opens the editor", one && !pop.hidden, [one, pop.hidden]);
    const gone = computedValue(w, box(), "display", null, { width: 1440 });
    T.check("sources: the hidden row draws nothing", !!gone && gone.value === "none", gone && gone.value);
  });
  await scenario("sources, a later good poll", async () => {
    const now = { hub: fail(503, "starting") }, w = await bootDashboard({ aux: SHELL, routes: { "/api/hub": () => now.hub } });
    const d = w.document;
    w.__run("setView('mind')"); w.settingsShow("sources"); await settle(w, 14);
    now.hub = HUB; w.__run("refreshHub()"); await settle(w, 14);
    T.check("sources: the page's own next read repairs the rows without a press", d.querySelector("#set-src-stocks [data-src]").textContent === "AAPL, NVDA" && d.getElementById("set-src-fail").hidden,
      d.getElementById("set-sources").textContent);
  });
  // ---- a key still held from the row that opened a pop-out -------------------
  await scenario("held Enter", async () => {
    const w = await bootDashboard({ aux: SHELL, routes: { "/api/hub": HUB, "/api/chat": { error: "refused" } } });
    const d = w.document, pop = d.getElementById("wpop"), sent = () => w.__fetches.filter((f) => /\/api\/chat$/.test(f.url)).length;
    await settle(w); w.__run("openPop('markets')"); await settle(w);
    const ask = d.getElementById("pop-ask");
    w.__key(ask, "Enter", { repeat: true }); await settle(w);
    T.check("held Enter: the ask box does not take it for an ask", !pop.hidden && sent() === 0, [pop.hidden, sent()]);
    ask.value = "why"; const kd = w.__key(ask, "Enter"); await settle(w);
    T.check("held Enter: a key that asked is spent, so the composer gets no empty line from it", kd.defaultPrevented === true);
    const inp = d.getElementById("input"), put = inp.value;
    w.__key(inp, "Enter", { repeat: true }); await settle(w);
    T.check("held Enter: ...and the composer it hands over to does not send it", pop.hidden && /^why/.test(put) && sent() === 0, [pop.hidden, put, sent()]);
    w.__key(inp, "Enter"); await settle(w);
    T.check("held Enter: a fresh Enter sends once", sent() === 1, sent());
  });
  // ---- a jump to a card: it is aimed again once the smooth scroll is over ----
  await scenario("jump", async () => {
    const w = await bootDashboard({ aux: SHELL });
    const d = w.document, view = d.getElementById("view-mind"), go = [];
    // smooth only on the panel already open, which is where a card moving meanwhile was missed
    w.__run("setView('mind')"); await settle(w, 14); w.settingsShow("connections"); await settle(w);
    const card = d.createElement("section"); card.id = "mind-extra-jump"; card.className = "card";
    d.querySelector("#sec-connections .set-body").appendChild(card);
    await settle(w); w.__flushTimers(4); await settle(w);   // the shell's own pass over a new card is done
    const at = (top) => { card.__rect = { left: 0, top: top, width: 600, height: 400 }; };
    [view, d.scrollingElement, d.documentElement].forEach((el) => { if (el) el.scrollTo = (o) => { go.push(o.behavior); el.scrollTop = o.top; }; });
    const tops = () => [view, d.scrollingElement, d.documentElement].map((el) => (el && el.scrollTop) || 0);
    // the DOM's timers fire when flushed: let the 600 ms the scroll owns pass first
    const over = async () => { await new Promise((r) => setTimeout(r, 660)); w.__flushTimers(1); await settle(w); };
    const near = (y) => tops().some((t) => Math.abs(t - y) <= 80);
    at(900); w.settingsShow("connections", "mind-extra-jump");
    at(1500);                                          // the cards above it re-mount while the scroll runs
    await over();
    T.check("jump: it starts as a smooth scroll", go[0] === "smooth", go);
    T.check("jump: ...and a card that moved meanwhile is still brought to the top", near(1500), tops());
    go.length = 0; at(900); w.settingsShow("connections", "mind-extra-jump"); at(1500);
    w.dispatchEvent(new w.Event("wheel")); const was = tops().join();
    await over();
    T.check("jump: an owner who has started scrolling is not moved", tops().join() === was, [was, tops().join()]);
  });
  // ---- memory-4 on Data & Network: the same switch, the same words -----------
  await scenario("network switch", async () => {
    const now = { on: false, post: { __reject: "connection lost" }, stored: true };
    const w = await bootDashboard({ aux: ["aux_onboarding.js", "aux_network.js", "aux_settings_shell.js"], routes: { "/api/claude/escalate": (u, i) => {
      if (i && i.method === "POST") { if (now.stored) now.on = JSON.parse(i.body).enabled === true; return now.post; }
      return { ok: true, enabled: now.on };
    } } });
    w.__run("setView('mind')"); await settle(w, 14); w.settingsShow("connections"); await settle(w, 14);
    const sw = () => w.document.querySelector("#mind-extra-network input[data-pref=claude_escalation]"), err = () => (w.document.querySelector(".neterr-live") || {}).textContent || "";
    const press = async () => { sw().checked = !sw().checked; sw().dispatchEvent(new w.Event("change", { bubbles: true })); await settle(w, 14); };
    await press();
    T.check("network: a write that landed with its answer lost is On, with no error", now.on && sw().checked && err() === "", [now.on, sw().checked, err()]);
    now.stored = false; now.post = fail(500, "not available"); await press();
    T.check("network: a refusal has the Bridge row's reason", sw().checked && /: the dashboard hit an error\.$/.test(err()), [sw().checked, err()]);
  });
  T.done();
})().catch(function (e) { console.log("FAIL crashed: " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
