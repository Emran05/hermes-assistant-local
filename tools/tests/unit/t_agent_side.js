// t_agent_side.js — the Agent page beside the app's one sidebar (2026-12-21).
//
//   * the conversations (#chat-side) live in the sidebar for good; only the
//     chat itself moves in and out of the page
//   * the sidebar is told which page it is on, the old view names included
//   * the page's strip: the conversation's name and nothing else, until
//     something cannot wait; what the panel's foot has instead
//   * the slot above the model row repeats neither the model's state nor the
//     pages above it
//   * the panel's docking line: one question about the page area, asked by the
//     script and by the CSS, and what survives crossing it
//   * the sidebar closed: the strip names the conversation as it did, its menu
//     has search and New, and a focus that was in the list is not lost
//
// The REAL index.html + aux_agent.js + aux_context.js + aux_desktop.js in the
// mini DOM. How wide things really are is tools/tests/browser/t_agent_rail_real.js.
"use strict";
const fs = require("fs");
const path = require("path");
const { bootDashboard, computedValue, harness } = require("./_a11y_dom.js");
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const T = harness();
const AUX = ["aux_desktop.js", "aux_agent.js", "aux_context.js"];   // index.html's own order
const roomy = (q) => /min-width:\s*1[01]00px/.test(q);      // a window with room for the sidebar beside the page

async function scenario(name, fn) {
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}
const css = (w, el, prop, env) => (computedValue(w, el, prop, null, env) || {}).value;
// the page area, and the browser telling whoever watches it
function pageArea(w, width) {
  const s = w.document.querySelector(".stage");
  s.getBoundingClientRect = () => ({ top: 0, bottom: 900, left: 0, right: width, width: width, height: 900 });
  (w.__ros || []).filter((o) => (o.t || []).indexOf(s) >= 0).forEach((o) => o.cb([{ target: s }], o));
}
async function boot(o) {
  o = o || {};
  const w = await bootDashboard({ aux: AUX, media: roomy, routes: Object.assign({
    "/api/sessions": { sessions: [{ id: "a", title: "Weather this weekend" }, { id: "b", title: "Plan the move" }], total: 2 },
    "/api/actions": { actions: [{ label: "Plan my day", prompt: "x" }, { label: "Find a file", prompt: "y" }] }
  }, o.routes || {}), before: o.before });
  await w.__tick();
  return w;
}
const at = (w) => { const r = w.document.documentElement; return r.getAttribute("data-page") + " " + r.getAttribute("data-side"); };

(async function main() {
  console.log("the Agent page and the sidebar");

  await scenario("the conversations stay in the sidebar", async function () {
    const w = await boot(), d = w.document;
    const side = d.getElementById("chat-side"), slot = d.getElementById("agent-side"), col = d.querySelector(".chatcol"), home = col.parentNode;
    T.check("#chat-side is in the sidebar's slot, and there is one #agent-side", slot.contains(side) && slot.closest("#side-slot") && d.querySelectorAll("#agent-side").length === 1);
    let moved = 0;
    new w.MutationObserver(() => { moved++; }).observe(slot, { childList: true });
    for (const v of ["agent", "hub", "agent", "mind", "agent"]) {
      w.__run("setView('" + v + "')"); await w.__tick();
      T.check(v + ": the list is where it was, the chat is " + (v === "agent" ? "on the page" : "back in the deck"),
        slot.contains(side) && (v === "agent" ? d.getElementById("agent-stream").contains(col) : col.parentNode === home));
    }
    T.check("...it was never taken out and put back", moved === 0, moved);
    T.check("#view-agent has no left column of its own", !d.querySelector("#view-agent #agent-side,#view-agent .chatside"));
    T.check("no page error", w.__errors.length === 0, w.__errors.map(String));
  });

  await scenario("the sidebar is told the page", async function () {
    const w = await boot(), d = w.document, calls = [], page = w.hermesSide.page;
    w.hermesSide.page = function (v) { calls.push(v); return page.apply(this, arguments); };
    w.__run("setView('agent')");
    T.check("setView('agent') tells it, before the chat is moved in", calls[0] === "agent" && at(w) === "agent open", [calls, at(w)]);
    for (const [v, tab] of [["console", "record"], ["desktop", "screen"]]) {
      w.__run("setView('hub')"); calls.length = 0;
      w.__run("setView('" + v + "')"); await w.__tick();
      T.check("the old view '" + v + "' is the Agent page, on " + tab, calls.length > 0 && calls.every((c) => c === "agent" || c === v) && at(w) === "agent open" && !d.getElementById("view-agent").hidden && d.getElementById("ag-railtab-" + tab).getAttribute("aria-selected") === "true", [calls, at(w)]);
    }
    const t = d.getElementById("tab-agent");
    T.check("the tab is an icon and its word, named in its title too", !!t.querySelector(".ic") && t.querySelector(".lbl").textContent === "Agent" && t.textContent.trim() === "Agent" && t.title === "Agent");
    T.check("Hub, Agent, Settings, in that order", [...d.querySelectorAll(".seg [role=tab]")].filter((b) => css(w, b, "display") !== "none").map((b) => b.id).join() === "tab-hub,tab-agent,tab-mind");
  });

  await scenario("up and down over the three pages", async function () {
    const w = await boot(), d = w.document, $ = (id) => d.getElementById(id);
    d.querySelectorAll(".seg [role=tab]").forEach((b) => { b.__cssHidden = css(w, b, "display") === "none"; });
    const seen = []; $("tab-hub").focus();
    for (const k of ["ArrowDown", "ArrowDown", "ArrowDown", "ArrowUp", "ArrowUp", "Home", "End"]) { w.__key(d.activeElement, k); seen.push(d.activeElement.id.slice(4)); }
    T.check("ArrowDown and ArrowUp go round them, Home and End reach the ends", seen.join() === "agent,mind,hub,mind,agent,hub,mind", seen);
    T.check("...and none of it switched the page", at(w) === "hub open");
  });

  await scenario("the strip", async function () {
    const w = await boot(), d = w.document, $ = (id) => d.getElementById(id), bar = $("agent-bar"), hero = $("agent-hero"), btn = $("ag-railbtn");
    w.__run("setView('agent')"); await w.__tick();
    w.hermesContext.renderChip({ found: true, prompt_tokens: 24100, cache_pct: 95.9, prefill_s: 1.2, window: 262144, pct_of_window: 9 });
    $("ag-deepbtn").classList.add("show");     // there are dialogues to show
    T.check("it is the page's one strip, over the chat", bar.classList.contains("pstrip") && bar.nextElementSibling === $("agent-stream") && d.querySelectorAll("#view-agent .pstrip").length === 1);
    T.check("it holds the conversation's name and a place for what cannot wait", [...bar.children].map((e) => e.id).join() === "ag-name,ag-note" && $("ag-name").contains($("ag-title")) && $("ag-note").hidden, [...bar.children].map((e) => e.id));
    T.check("...and stops short of the panel's button, which ends the row", css(w, bar, "padding-right") === "40px" && css(w, btn, "position") === "absolute" && css(w, btn, "right") === "0" && css(w, btn, "width") === "28px");
    T.check("the state, the context, the dialogues and the model are the panel's foot",
      [...hero.children].map((e) => e.id || e.className).join() === "sig,state,ctx-chip,ag-deepbtn,ag-stop,ag-brain" && hero === $("agent-rail").lastElementChild && !hero.classList.contains("pstrip"), [...hero.children].map((e) => e.id || e.className));
    T.check("the chip is gone from the header", !d.querySelector("body>header #ctx-chip"));
    const chip = $("ctx-chip"), more = chip.querySelector(".more"), badge = $("ag-brain"), words = $("ag-deepbtn-t");
    T.check("all of it is written out there, however narrow the chat", !$("agent-center").contains(hero) && [chip, more, badge, words, $("ag-s1")].every((e) => css(w, e, "display") !== "none"));
    T.check("the way to the dialogues says so, and is titled", /Claude dialogues/.test(words.textContent) && !!$("ag-deepbtn").title);
    const chat = d.querySelector("#agent-stream .chat");
    T.check("no card round the chat: no fill, no edge, no corners, no shadow", !chat.classList.contains("card") && !chat.classList.contains("glass") && ["background", "border", "border-radius", "box-shadow"].every((p) => css(w, chat, p) === undefined), chat.className);
    T.check("one column: the words, the chips, the files and the composer stand in the same measure", ["msgs", "actions", "attachbar"].every((id) => /var\(--beside\)/.test(css(w, $(id), "padding"))) && /var\(--beside\)/.test(css(w, d.querySelector(".composer"), "margin")) && css(w, chat, "--column") === "720px");
  });

  await scenario("the slot above the model row", async function () {
    const w = await boot(), d = w.document;
    w.__run("setView('agent')"); await w.__tick(); await w.__run("renderChatSide()"); await w.__tick();
    const tools = [...d.querySelectorAll("#cs-tools .cs-item")].map((e) => e.textContent.trim());
    T.check("Tools is the quick actions, without a second way to the Hub", tools.join() === "Plan my day,Find a file", tools);
    for (const [state, over] of [["paused", "agentPaused=true;agentIdle=false"], ["asleep", "agentPaused=false;agentIdle=true"]]) {
      w.__run(over + ";lastMem={footprint_gb:0,limit_gb:50};"); w.__run("renderAIInfo()"); w.__run("window.__agentTest.refreshIdle()"); await w.__tick();
      T.check(state + ": Local AI does not say so, the row below does", !/paused|asleep|awake/i.test(d.getElementById("cs-ai").textContent), d.getElementById("cs-ai").textContent);
    }
  });

  // heights: the list gives way to its floor, then the sections share the rest
  await scenario("the sections in a short window", async function () {
    const w = await boot(), d = w.document, $ = (id) => d.getElementById(id), side = $("chat-side"), list = $("cs-convos");
    w.__run("setView('agent')"); await w.__tick(); await w.__run("renderChatSide()"); await w.__tick();
    // chat-side `h` high, 100 of it fixed (heads and search), Tools 240 and Local AI 96 of content
    let H = 0; const FLOOR = 128, OF = { "cs-tools": 240, "cs-ai": 96 }, was = w.getComputedStyle;
    w.getComputedStyle = function (e) { const s = was.apply(this, arguments); return e === list ? Object.assign(Object.create(s), { minHeight: FLOOR + "px" }) : s; };
    const get = (el, k, f) => Object.defineProperty(el, k, { configurable: true, get: f });
    const want = (id) => ($(id).hidden ? 0 : OF[id]), whole = (id) => $(id).classList.contains("whole");
    // flex: a whole section keeps its height, the others shrink before the list's floor is touched
    const left = () => Math.max(0, H - 100 - FLOOR - ["cs-tools", "cs-ai"].reduce((n, id) => n + (whole(id) ? want(id) : 0), 0));
    const high = (id) => (whole(id) ? want(id) : Math.min(want(id), left()));
    get(side, "clientHeight", () => H); get(side, "offsetHeight", () => H);
    get(side, "scrollHeight", () => Math.max(H, 100 + FLOOR + high("cs-tools") + high("cs-ai")));
    get(list, "offsetHeight", () => Math.max(FLOOR, H - 100 - high("cs-tools") - high("cs-ai")));
    ["cs-tools", "cs-ai"].forEach((id) => { get($(id), "offsetHeight", () => high(id)); get($(id), "scrollHeight", () => OF[id]); });
    const size = (h) => { H = h; w.__ros.filter((o) => (o.t || []).indexOf(side) >= 0).forEach((o) => o.cb([{ target: side }], o)); };
    const say = () => ["tools", "ai"].map((n) => n + ($("cs-" + n).hidden ? "-" : "+") + ($("cs-" + n + "-hd").getAttribute("aria-expanded") === "true" ? "+" : "-")).join(" ");
    const stored = () => w.localStorage.getItem("hermes_agent_side");
    size(700); T.check("room: Local AI is open", say() === "tools-- ai++", say());
    size(240); T.check("12px left for it: it folds behind its heading, and nothing is stored", say() === "tools-- ai--" && !stored(), [say(), stored()]);
    size(700); T.check("room again: it is back", say() === "tools-- ai++", say());
    size(240); $("cs-ai-hd").click();
    T.check("opened by hand there: all of it, and the column scrolls to it", say() === "tools-- ai++" && whole("cs-ai") && side.scrollTop === side.scrollHeight, [say(), side.scrollTop]);
    $("cs-tools-hd").click();
    T.check("Tools opened after it: the last one pressed is the one shown", say() === "tools++ ai--", say());
    size(700); T.check("room for both: both, neither forced", say() === "tools++ ai++" && !whole("cs-tools") && !whole("cs-ai"), say());
    size(240); $("cs-tools-hd").click();
    T.check("closed by hand: closed, and remembered", say() === "tools-- ai--" && JSON.parse(stored()).tools === false, [say(), stored()]);
    size(0); T.check("the sidebar closed (no height): nothing is folded for it", $("cs-ai").hidden === true && w.__errors.length === 0, w.__errors.map(String));
  });

  await scenario("the panel's tabs and the window's drag band", async function () {
    const w = await boot(), pad = +/PAD = (\d+)/.exec(fs.readFileSync(path.join(REPO, "dashboard", "aux_window.js"), "utf8"))[1];
    const m = /^-(\d+)px -\d+px$/.exec((computedValue(w, w.document.getElementById("ag-railtab-screen"), "inset", "::after") || {}).value || "");
    T.check("a tab's target ends where the band is cut out for it: no row of it drags the window", !!m && +m[1] <= pad && 28 + 2 * m[1] >= 36, [m && m[0], pad]);
  });

  await scenario("the docking line", async function () {
    const w = await boot(), d = w.document, A = w.__agentTest, rail = d.getElementById("agent-rail"), btn = d.getElementById("ag-railbtn");
    const tab = (n) => d.getElementById("ag-railtab-" + n), stored = () => w.localStorage.getItem("hermes_panel");
    const shown = (p) => css(w, rail, "display", { page: p }) !== "none";
    w.__run("setView('agent')"); await w.__tick(); w.hermesContext.renderChip({ found: true, prompt_tokens: 100 });
    pageArea(w, 1186);
    T.check("closed until it is asked for, and nothing is stored", !shown(1186) && btn.getAttribute("aria-expanded") === "false" && stored() === null, stored());
    btn.focus(); btn.click(); await w.__tick();
    T.check("the button opens it beside the chat, and keeps the focus", shown(1186) && btn.getAttribute("aria-expanded") === "true" && !rail.classList.contains("open") && d.activeElement === btn && stored() === '{"open":true}', [stored(), d.activeElement.id]);
    for (const p of [640, 1018, 1049, 1050, 1186, 1600]) {
      pageArea(w, p);
      T.check(p + "px of page: the script and the CSS agree", A.railNarrow() === !shown(p) && A.panelShown() === shown(p) && A.railNarrow() === (p < A.RAIL_DOCK) && css(w, btn, "display", { page: p }) !== "none", A.railNarrow());
    }
    T.check("no question about the window's width is left in the page's sheets",
      !/@media[^{]*width/.test(d.getElementById("agent-css").textContent + d.getElementById("ctx-chip-style").textContent));
    pageArea(w, 1018); await w.__tick();
    T.check("less room: it folds away behind its button", !shown(1018) && btn.getAttribute("aria-expanded") === "false" && stored() === '{"open":true}');
    btn.focus(); btn.click(); await w.__tick();
    tab("screen").click(); tab("screen").focus(); await w.__tick();
    T.check("(setup) it is open over the page on Screen, focus on its tab", rail.classList.contains("open") && shown(1018) && d.activeElement === tab("screen"));
    const st = () => [rail.classList.contains("open"), btn.getAttribute("aria-expanded"), tab("screen").getAttribute("aria-selected"), d.activeElement.id].join();
    pageArea(w, 1186); await w.__tick();
    T.check("more room: it stands beside the chat, same tab, same focus", shown(1186) && st() === "false,true,true,ag-railtab-screen", st());
    pageArea(w, 1190); pageArea(w, 1018); await w.__tick();
    T.check("less again: it is over the page again, same tab, same focus", st() === "true,true,true,ag-railtab-screen", st());
    pageArea(w, 1186); d.getElementById("side-toggle").focus(); pageArea(w, 1018); await w.__tick();
    T.check("...and it takes no focus from where the owner is", st() === "true,true,true,side-toggle", st());
    const press = (el) => { el.dispatchEvent(new w.Event("pointerdown", { bubbles: true })); w.__click(el); };
    press(d.getElementById("side-toggle")); press(d.getElementById("side")); press(d.getElementById("side-scrim"));
    T.check("the sidebar, its button and the scrim under it are not a press outside", rail.classList.contains("open"));
    btn.click();
    pageArea(w, 1186); await w.__tick();
    T.check("the one that stood beside the chat, closed by the owner, stays closed there too", !shown(1186) && stored() === '{"open":false}', stored());
    pageArea(w, 1018); await w.__tick();
    T.check("...and back", !rail.classList.contains("open"));
    btn.click(); press(d.getElementById("agent-stream")); await w.__tick();
    T.check("over the page a press outside closes it, and that is not stored", !rail.classList.contains("open") && stored() === '{"open":false}', stored());
    btn.click(); btn.click(); pageArea(w, 1186); await w.__tick();
    T.check("...nor is opening it for a look", !shown(1186) && stored() === '{"open":false}', stored());
    btn.click(); await w.__tick(); tab("screen").focus(); pageArea(w, 1018); await w.__tick();
    T.check("one with the focus in it does not fold away under it", st() === "true,true,true,ag-railtab-screen", st());
    pageArea(w, 1186); await w.__tick(); tab("screen").focus(); btn.click(); await w.__tick();
    T.check("closed beside the chat with the focus in it: the focus is on its button", !shown(1186) && d.activeElement === btn, d.activeElement && d.activeElement.id);
    pageArea(w, 1018); btn.click(); await w.__tick();
    w.__run("setView('hub')"); pageArea(w, 1186); pageArea(w, 1018); await w.__tick();
    T.check("on another page the line does nothing", !rail.classList.contains("open") && d.getElementById("view-agent").hidden && stored() === '{"open":false}', stored());
  });

  await scenario("Stop stays where it is", async function () {
    const w = await boot(), d = w.document, $ = (id) => d.getElementById(id), hero = $("agent-hero"), stop = $("ag-stop"), talks = $("ag-deepbtn");
    w.__run("setView('agent')"); await w.__tick();
    const has = (e) => css(w, e, "display", { page: 900 }) !== "none" && !e.hidden, runs = async (on) => { stop.hidden = !on; await w.__tick(); };
    w.hermesContext.renderChip({ found: true, prompt_tokens: 24100, cache_pct: 95.9, prefill_s: 1.2, window: 262144, pct_of_window: 9 });
    const chip = $("ctx-chip");
    pageArea(w, 900); $("ag-railbtn").click(); await w.__tick();
    chip.hidden = true; talks.classList.remove("show");
    await runs(true);
    T.check("(setup) the panel lies over the page and has its Stop", $("agent-rail").classList.contains("open") && has(stop));
    chip.hidden = false; talks.classList.add("show"); await w.__tick();
    T.check("what first comes into the panel's foot during a turn is held back: it would lift Stop from under the pointer", !has(chip) && !has(talks), hero.dataset.late);
    await runs(false);
    T.check("...and is there when the turn is over", has(chip) && has(talks) && !hero.hasAttribute("data-late"));
    await runs(true);
    T.check("what was there before the turn stays there in it", has(chip) && has(talks), hero.dataset.late);
  });

  await scenario("the sidebar closed", async function () {
    const w = await boot(), d = w.document, $ = (id) => d.getElementById(id);
    w.__run("setView('agent')"); await w.__tick();
    const item = $("agent-side").querySelector("button,[tabindex],input");
    item.focus();
    T.check("(setup) open, with the focus in the list", at(w) === "agent open" && $("agent-side").contains(d.activeElement));
    T.check("the strip says which conversation this is", css(w, $("ag-title"), "display") !== "none" && $("ag-title").textContent === "New conversation", $("ag-title").textContent);
    w.hermesSide.toggle(); await w.__tick();
    T.check("closing it takes the list out of sight and out of reach", at(w) === "agent closed" && css(w, $("side"), "visibility") === "hidden" && $("side").inert === true && $("side").contains($("agent-side")));
    T.check("...and the strip still says it", css(w, $("ag-title"), "display") !== "none" && $("ag-title").textContent === "New conversation", $("ag-title").textContent);
    T.check("...and the focus goes to the button that closed it, not to nowhere", d.activeElement === $("side-toggle"), d.activeElement && d.activeElement.id);
    $("ag-title").click(); await w.__tick();
    ["chat-find", "newchat", "exportchat", "delchat"].forEach((id) =>
      T.check("the title's menu has #" + id, !!$(id) && $("chat-menu").contains($(id)) && !$("chat-menu").hidden && css(w, $(id), "display") !== "none" && !$(id).hidden));
    const names = [...$("sessions").querySelectorAll("option")].map((o) => o.value);
    T.check("#sessions is only the list of their names now", $("sessions").hidden && names.join().indexOf("a,b") >= 0, names);
    $("ag-title").click(); await w.__tick();
    $("input").focus(); w.hermesSide.toggle(); await w.__tick();
    T.check("a focus that was not in it stays", d.activeElement === $("input"));
    T.check("open again, the strip is the same", css(w, $("ag-title"), "display") !== "none" && css(w, $("newchat"), "display") !== "none");
    T.check("no page error", w.__errors.length === 0, w.__errors.map(String));
  });

  T.done();
})().catch(function (e) { console.log("  FAIL crashed: " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
