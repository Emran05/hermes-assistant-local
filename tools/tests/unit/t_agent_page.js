// t_agent_page.js — the page round the conversation (2026-12-22): one strip,
// one column, and everything else behind one click.
//
//   * the title is a button: its menu has all there is to do with a
//     conversation, works from the keyboard, and on one with nothing in it the
//     rows that have nothing to act on stay and do nothing
//   * the composer's + has the file and every quick action; the chips stand in
//     the page only while the conversation is empty, Clipboard always last
//   * an empty conversation: the figure, at home, one line, the chips; it
//     answers the pointer, the keys and a chip under either, there and nowhere
//     else; it is gone before anything else is drawn
//   * a fact is marked once: no dot on the sidebar's button for what the Agent
//     page says in words
//
// The REAL index.html + aux_agent.js + aux_clip.js in the mini DOM; the figure
// is a stand-in that counts (its own suite is t_figure.js). What it looks like
// is tools/tests/browser/t_agent_rail_real.js.
"use strict";
const fs = require("fs"), path = require("path");
const { bootDashboard, computedValue, harness } = require("./_a11y_dom.js");
const T = harness();
const roomy = (q) => /min-width:\s*1[01]00px/.test(q);
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const css = (w, el, prop, pseudo) => (computedValue(w, el, prop, pseudo || null) || {}).value;
const ACTS = [{ label: "Plan my day", prompt: "Plan it" }, { label: "Find a file", prompt: "Find it" }];
const SAID = { messages: [{ role: "user", text: "When do the movers come?" }, { role: "assistant", text: "At nine." }], title: "The move", pinned: true };

async function scenario(name, fn) {
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}
async function boot(o) {
  o = o || {};
  const figs = [];
  const w = await bootDashboard({ aux: o.aux || ["aux_agent.js", "aux_clip.js"], media: roomy, routes: Object.assign({
    "/api/sessions": { sessions: [{ id: "a", title: "The move", pinned: true }, { id: "b", title: "Another" }], total: 2 },
    "/api/actions": { actions: ACTS }
  }, o.routes || {}), before: (w) => {
    w.HermesFigure = { create(el, opt) { const f = { el, opt, still_: 0, gone: 0, live: 0, said: [], still() { f.still_++; }, near(x, y) { f.said.push("near " + [x, y]); }, tap() { f.said.push("tap"); }, set(s) { f.said.push(s); }, start() { f.live++; }, destroy() { f.gone++; } }; figs.push(f); return f; } };
    if (o.before) o.before(w);
  } });
  await w.__tick(); w.__run("setView('agent')"); await w.__tick();
  w.__figs = figs;
  return w;
}
const key = (w, el, k, more) => { const e = new w.KeyboardEvent("keydown", Object.assign({ key: k, bubbles: true, cancelable: true }, more || {})); el.dispatchEvent(e); return e.defaultPrevented; };
const rows = (m) => [...m.querySelectorAll('[role="menuitem"]')];

(async function main() {
  console.log("the page round the conversation");

  await scenario("the title and its menu", async function () {
    const w = await boot({ routes: { "/api/history": SAID } }), d = w.document, $ = (id) => d.getElementById(id), menu = $("chat-menu"), b = $("ag-title");
    await w.__run("(async()=>{session='a';await loadHistory();await loadSessions();chatTitle();})()"); await w.__tick();
    T.check("the strip has the conversation's name, on a button that says it opens a menu", b.textContent === "The move" && b.getAttribute("aria-haspopup") === "menu" && b.getAttribute("aria-controls") === "chat-menu" && b.getAttribute("aria-expanded") === "false", b.textContent);
    b.focus(); b.click(); await w.__tick();
    T.check("all there is to do with a conversation, in one list", !menu.hidden && b.getAttribute("aria-expanded") === "true" && rows(menu).map((r) => r.textContent.trim()).join("|") === "New conversation|Search everything|Rename|Unpin|Export as Markdown|Delete", rows(menu).map((r) => r.textContent.trim()));
    T.check("...every row can act: something was said here", rows(menu).every((r) => !r.hasAttribute("aria-disabled")));
    b.click(); T.check("the same button closes it", menu.hidden && b.getAttribute("aria-expanded") === "false");
    key(w, b, "ArrowDown"); T.check("ArrowDown opens it, on the first row", !menu.hidden && d.activeElement === $("newchat"), d.activeElement && d.activeElement.id);
    key(w, d.activeElement, "Escape"); await w.__tick();
    T.check("Esc closes it and gives the focus back", menu.hidden && d.activeElement === b, d.activeElement && d.activeElement.id);
    key(w, b, "ArrowUp"); T.check("ArrowUp opens it on the last", !menu.hidden && d.activeElement === $("delchat"), d.activeElement && d.activeElement.id);
    $("input").focus(); $("delchat").dispatchEvent(Object.assign(new w.Event("focusout", { bubbles: true }), { relatedTarget: $("input") }));
    T.check("the focus leaves it: it closes behind it", menu.hidden);
    b.click(); d.body.dispatchEvent(new w.Event("pointerdown", { bubbles: true })); T.check("a press anywhere else closes it", menu.hidden);
    b.click(); $("chat-ren").click(); await w.__tick();
    const f = d.querySelector("#ag-name .cs-rename");
    T.check("Rename: the name is a field where it stood", menu.hidden && !!f && f.value === "The move" && d.activeElement === f, f && f.value);
    key(w, f, "Escape"); await w.__tick();
    T.check("...Esc leaves the name as it was", !d.querySelector("#ag-name .cs-rename") && b.textContent === "The move");
    b.click(); $("chat-find").click(); await w.__tick();
    T.check("Search everything: its layer, with the focus in the field", !$("cvfind").hidden && !$("chat-q").hidden && d.activeElement === $("chat-q"));
    T.check("no page error", w.__errors.length === 0, w.__errors.map(String));
  });

  await scenario("a conversation with nothing in it", async function () {
    const w = await boot(), d = w.document, $ = (id) => d.getElementById(id);
    const e = $("msgs").querySelector(".empty-chat"), live = () => w.__figs.filter((f) => !f.gone);
    T.check("one figure, 152px, in its state for this page, alive", live().length === 1 && live()[0].opt.size === 152 && live()[0].opt.state === "home" && live()[0].still_ === 0 && e.contains(live()[0].el), w.__figs.length);
    const f0 = live()[0], chips = [...$("actions").querySelectorAll(".chip")], fire = (el, type, more) => el.dispatchEvent(new w.Event(type, Object.assign({ bubbles: true }, more || {}))), told = () => f0.said.splice(0).join("|");
    const move = (kind) => { const m = new w.Event("pointermove", { bubbles: true }); Object.assign(m, { clientX: 300, clientY: 200, pointerType: kind }); $("msgs").dispatchEvent(m); };
    move("mouse"); move("touch"); fire($("input"), "input");
    T.check("...which gives way to the pointer (a finger has none) and hears a key", told() === "near 300,200|tap", f0.said);
    fire(chips[1], "pointerover"); fire(chips[1], "pointerout"); fire(chips[0], "focusin"); fire(chips[0], "focusout");
    T.check("...and shows the work of the quick action under the pointer or the focus, then is at home again", told() === "searching|home|memory|home", f0.said);
    w.__run("setView('hub')"); move("mouse"); fire($("input"), "input");
    T.check("...and none of it while another page is in front: each draws", told() === "", f0.said);
    w.__run("setView('agent')"); await w.__tick();
    T.check("...one short line, and the rest of it in its title", e.children.length === 2 && e.textContent.trim() === "Ask the assistant on this Mac" && /tasks, calendar and the folders you granted/.test(e.querySelector(".big").title), e.textContent);
    T.check("the quick actions stand under it", css(w, $("actions"), "display") !== "none" && [...$("actions").querySelectorAll(".chip")].map((c) => c.textContent).join() === "Plan my day,Find a file,Clipboard", $("actions").textContent);
    $("ag-title").click();
    T.check("its menu: nothing saved, so nothing to rename, pin, export or delete; each row says why",
      rows($("chat-menu")).filter((r) => r.getAttribute("aria-disabled") === "true").map((r) => r.id).join() === "chat-ren,chat-pin,exportchat,delchat" && /Nothing saved/.test($("delchat").title) && $("chat-pin").textContent === "Pin");
    const calls = w.__calls ? w.__calls.length : 0;
    $("delchat").click(); $("chat-ren").click(); await w.__tick();
    T.check("...and a press on one does nothing", !$("chat-menu").hidden && !d.querySelector("#ag-name .cs-rename") && (!w.__calls || w.__calls.length === calls));
    $("ag-title").click();
    w.__run("addBubble('Hello','user')"); await w.__tick();
    T.check("the first message: figure and line are gone, and the figure first", !$("msgs").querySelector(".empty-chat") && live().length === 0);
    T.check("...and no chips over the composer any more", css(w, $("actions"), "display") === "none", css(w, $("actions"), "display"));
    w.__run("$('newchat').click()"); await w.__tick();
    T.check("New conversation: they are back, still one figure", live().length === 1 && css(w, $("actions"), "display") !== "none");
    w.__run("emptyState();emptyState()"); T.check("drawn again and again: never two", live().length === 1);
    T.check("no page error", w.__errors.length === 0, w.__errors.map(String));
  });

  await scenario("the composer's +", async function () {
    const w = await boot({ routes: { "/api/history": SAID } }), d = w.document, $ = (id) => d.getElementById(id), menu = $("plus-menu"), sent = [];
    await w.__run("(async()=>{session='a';await loadHistory();})()"); await w.__tick();
    w.__run("sendMsg=function(t){(window.__sent=window.__sent||[]).push(t)}");
    T.check("a conversation that has begun has no chips of its own", css(w, $("actions"), "display") === "none");
    $("plusbtn").click();
    T.check("+ has the file first, then every quick action", !menu.hidden && rows(menu).map((r) => r.textContent).join() === "Attach a file,Plan my day,Find a file,Clipboard", rows(menu).map((r) => r.textContent));
    rows(menu)[1].click(); await w.__tick();
    T.check("a pick is the chip's own click, once, and the menu is gone", menu.hidden && JSON.stringify(w.__sent) === '["Plan it"]', w.__sent);
    $("plusbtn").click(); $("plusbtn").click(); $("plusbtn").click();
    T.check("opened again, its rows are there once", rows(menu).length === 4);
    let picked = 0; $("file").click = () => { picked++; }; $("attachbtn").click();
    T.check("Attach a file opens the file picker", picked === 1 && menu.hidden, picked);
    T.check("held down, a key presses a row once", key(w, menu, "Enter", { repeat: true }) === true);
  });

  await scenario("Clipboard is last whichever comes first", async function () {
    // aux_clip.js is there before the quick actions answer
    let answer; const w = await boot({ aux: ["aux_agent.js"], routes: { "/api/actions": { actions: [] } } }), d = w.document, box = d.getElementById("actions");
    box.innerHTML = ""; w.__run(fs.readFileSync(path.join(REPO, "dashboard", "aux_clip.js"), "utf8"), "aux_clip.js"); await w.__tick();
    T.check("(setup) only Clipboard so far", box.children.length === 1 && box.children[0].id === "clip-launch", box.textContent);
    const src = fs.readFileSync(path.join(REPO, "dashboard", "index.html"), "utf8");
    const at = src.indexOf("fetch('/api/actions')"), body = src.slice(src.lastIndexOf("(async()=>{", at), src.indexOf("})();", at) + 5);
    T.check("(setup) the page's own loader", at > 0 && /sendMsg\(a\.prompt\)/.test(body) && body.length < 1500, body.length);
    w.__routes["/api/actions"] = { actions: ACTS };
    await w.__run(body); await w.__tick();
    T.check("the quick actions go in front of it", [...box.querySelectorAll(".chip")].map((c) => c.textContent).join() === "Plan my day,Find a file,Clipboard", box.textContent);
  });

  await scenario("a fact is marked once", async function () {
    const w = await boot(), d = w.document, $ = (id) => d.getElementById(id), tg = $("side-toggle");
    const dot = () => css(w, tg, "display", "::after") !== "none" && css(w, tg, "background", "::after") !== undefined;
    w.hermesSide.toggle(); await w.__tick();
    for (const [kind, words] of [["wait", "An action is waiting for your approval"], ["off", "The local model is offline"]]) {
      w.hermesSide.cue(kind, words);
      w.__run("setView('agent')"); await w.__tick();
      const agent = dot(); w.__run("setView('hub')"); await w.__tick();
      T.check(kind + ": the dot is on the sidebar's button on the Hub, not on the Agent page, which says it in words", dot() === true && agent === false, [agent, dot()]);
      w.__run("setView('agent')"); await w.__tick();
      T.check("...its name says it on both", tg.getAttribute("aria-label").indexOf(words) >= 0, tg.getAttribute("aria-label"));
    }
    w.hermesSide.cue("new", "An update is available");
    T.check("an update, which the page does not say, keeps its dot there", dot() === true);
  });

  T.done();
})().catch(function (e) { console.log("  FAIL crashed: " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
