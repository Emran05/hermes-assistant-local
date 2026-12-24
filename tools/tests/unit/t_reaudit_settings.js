// Reaudit 2026-12-21, key "settings" — the Settings shell, its search and rail,
// Overview, Data & Sources, Models and Insights.
//
//   fail-settings-0   a refused or dropped pause was silent (or stuck on "Pausing…")
//   fail-settings-5   a failed read left "Nothing here yet" panels and an Off
//                     Claude switch nobody had read
//   fail-settings-10  failed Insights reads were drawn as empty states and zeros
//   placement-0       a search hit or an Overview row opened the panel, not the
//   geometry-3        card
//   code-shell-0      "Paused <time>" gave the time the page noticed the pause
//   fail-settings-17  Data & Sources was an empty panel
//
// The REAL index.html and aux_*.js run on the mini DOM; every request is
// answered by a route table.
"use strict";
const { bootDashboard, computedValue, harness, DEFAULT_MODELS } = require("./_a11y_dom.js");
const T = harness("reaudit settings");
const settle = async (w, n) => { for (let i = 0; i < (n || 8); i++) await w.__tick(); };
const fail = (status, error) => ({ __status: status, body: { ok: false, error: error } });
const DEAD = { __reject: "network down" };
const models = (o) => Object.assign(JSON.parse(JSON.stringify(DEFAULT_MODELS)), o);
const CAPS = { skills: { total: 2, categories: [], items: [] }, memory: { count: 0, facts: [] }, insights: { sessions: 4, tool_calls: 9, platforms: [], daily: [] } };
const noToast = (w) => { delete w.toast; };

async function scenario(name, fn) {
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}

(async function main() {
  // ---- fail-settings-0 ------------------------------------------------------
  await scenario("pause", async () => {
    const now = { models: models(), pause: null };
    const w = await bootDashboard({ aux: ["aux_settings_shell.js"], before: noToast,
      routes: { "/api/models": () => now.models, "/api/agent/pause": () => now.pause } });
    const d = w.document, title = () => d.getElementById("set-killttl").textContent, cap = () => d.getElementById("set-killcap").textContent;
    w.confirm = () => true;
    w.__run("setView('mind')"); await settle(w);
    const kill = d.getElementById("set-kill");
    T.check("pause: starts as Pause agent", title() === "Pause agent", title());

    now.pause = { ok: false, error: "bootout failed" };
    w.__click(kill); await settle(w);
    T.check("pause: a refusal is said beside the control, with its reason", title() === "Pause agent" && cap() === "Not paused: bootout failed", title() + " / " + cap());
    T.check("pause: ...and announced", d.getElementById("set-killalert").getAttribute("role") === "alert" && /Not paused: bootout failed/.test(d.getElementById("set-killalert").textContent));
    w.__run("loadModels()"); await settle(w);
    T.check("pause: ...and the next poll does not wipe it", cap() === "Not paused: bootout failed", cap());

    now.pause = DEAD;
    w.__click(kill); await settle(w);
    T.check("pause: a dropped request does not stay on Pausing…", title() === "Pause agent" && cap() === "Not paused: the dashboard did not answer", title() + " / " + cap());

    w.confirm = () => false; const n = w.__fetches.length;
    w.__click(kill); await settle(w);
    T.check("pause: Cancel sends nothing and leaves no reason behind", !w.__fetches.slice(n).some((f) => /agent\/pause/.test(f.url)) &&
      title() === "Pause agent" && !/Pausing|Not paused/.test(cap()), title() + " / " + cap());

    w.confirm = () => true;
    now.pause = () => { now.models = models({ paused: true }); return { ok: true }; };
    now.pause = now.pause();
    w.__click(kill); await settle(w); w.__run("loadModels()"); await settle(w);
    T.check("pause: an accepted pause becomes Resume agent", title() === "Resume agent" && cap() === "" && /^Resume the agent.*\(paused \d/.test(kill.title), [title(), cap(), kill.title]);
  });

  await scenario("paused at load", async () => {
    const w = await bootDashboard({ aux: ["aux_settings_shell.js"], routes: { "/api/models": models({ paused: true }) } });
    w.__run("setView('mind')"); await settle(w);
    const row = (x) => x.document.getElementById("set-kill").title;
    T.check("pause: found paused with no recorded time, it claims no time", w.document.getElementById("set-killttl").textContent === "Resume agent" && !/paused|\d/.test(row(w)), row(w));
    const at = new Date(); at.setHours(6, 5, 0, 0);
    const w2 = await bootDashboard({ aux: ["aux_settings_shell.js"], routes: { "/api/models": models({ paused: true, paused_at: at.getTime() / 1000 }) } });
    w2.__run("setView('mind')"); await settle(w2);
    T.check("pause: ...and with one, it shows when the agent was paused", /\(paused 6:05\s?AM\)/.test(row(w2)), row(w2));
  });

  // ---- fail-settings-5 ------------------------------------------------------
  await scenario("failed reads", async () => {
    const now = { caps: fail(500, "RuntimeError: boom"), claude: DEAD, hub: DEAD };
    const w = await bootDashboard({ aux: ["expand.js", "aux_settings_shell.js"], before: noToast, routes: {
      "/api/capabilities": () => now.caps, "/api/claude/escalate": () => now.claude, "/api/mind_extra": fail(500, "boom"), "/api/hub": () => now.hub } });
    const d = w.document;
    w.__run("setView('mind')"); await settle(w, 14);
    const view = d.getElementById("view-mind");
    T.check("load: nothing claims to be empty when nothing was read", !/Nothing here yet|Nothing is missing/.test(view.textContent));
    T.check("load: no exception name reaches the owner", !/RuntimeError/.test(view.textContent));
    const line = d.getElementById("mind-line");
    T.check("load: Overview says so and offers Retry", /^Could not load these settings/.test(line.textContent) && !!line.querySelector("button.mx-retry"), line.textContent);
    const empties = Array.from(d.querySelectorAll("#set-panels .set-empty")).filter((e) => !e.hidden && /Could not load these settings/.test(e.textContent));
    T.check("load: an empty panel says it could not load, with Retry", empties.length > 0 && empties.every((e) => { const b = e.querySelector("[data-set-retry]"); return b && !b.hidden; }), empties.length);

    const tog = d.getElementById("set-esc-tog"), rt = d.getElementById("set-esc-retry");
    T.check("escalation: an unread switch claims neither on nor off", !tog.hasAttribute("aria-checked") && tog.getAttribute("aria-disabled") === "true" && !tog.classList.contains("on"));
    T.check("escalation: ...says so, with Retry", d.getElementById("set-esc-err").textContent === "Could not read the switch" && !rt.hidden);
    const n = w.__fetches.length;
    w.__click(tog); await settle(w);
    T.check("escalation: ...and a click on it saves nothing", !w.__fetches.slice(n).some((f) => /escalate/.test(f.url) && f.init && f.init.method === "POST"));

    now.caps = CAPS; now.claude = { enabled: true };
    w.__click(line.querySelector("button.mx-retry")); await settle(w, 14);
    T.check("load: Retry reads again and the failure goes", !/Could not load these settings/.test(line.textContent), line.textContent);
    w.__click(rt); await settle(w);
    T.check("escalation: Retry shows the stored value", tog.getAttribute("aria-checked") === "true" && !tog.hasAttribute("aria-disabled") && rt.hidden);
    const shown = computedValue(w, rt, "display", null, { width: 1440 });
    T.check("escalation: a readable switch draws no Retry", !!shown && shown.value === "none", shown && shown.value);

    // Data & Sources, same outage
    w.settingsShow("sources"); await settle(w, 12);
    // said once for the panel (2026-12-21, settings round), not on each row
    const sf = d.getElementById("set-src-fail");
    T.check("sources: a hub that did not answer is not still Loading…", d.getElementById("set-sources").textContent.indexOf("Loading…") < 0 &&
      !sf.hidden && sf.querySelector("[role=status]").textContent === "Could not load the sources" && !!sf.querySelector("button"), d.getElementById("set-sources").textContent);
  });

  await scenario("escalation absent", async () => {
    const w = await bootDashboard({ aux: ["aux_settings_shell.js"], routes: { "/api/claude/escalate": fail(404, "not found") } });
    w.__run("setView('mind')"); await settle(w, 12);
    const b = w.document.getElementById("set-esc-block");
    T.check("escalation: a dashboard without the route shows no switch", !b || b.hidden || !b.isConnected);
  });

  // ---- fail-settings-10 -----------------------------------------------------
  await scenario("insights", async () => {
    const now = { extra: { error: "OperationalError: no such table" }, metrics: DEAD };
    const w = await bootDashboard({ aux: ["expand.js", "aux_metrics.js", "aux_mind_drill.js", "aux_settings_shell.js"], before: noToast, routes: {
      "/api/capabilities": CAPS, "/api/mind_extra": () => now.extra, "/api/metrics": () => now.metrics } });
    const d = w.document, text = (id) => (d.getElementById(id).querySelector(".body") || {}).textContent || "";
    for (const [name, extra] of [["an unreadable database", now.extra], ["three errored queries", { skill_usage_error: "OperationalError: x", model_mix_error: "x", tokens_error: "x" }], ["a 500", fail(500, "OperationalError: boom")], ["no answer", DEAD]]) {
      now.extra = extra;
      w.__run("setView('hub')"); w.__run("setView('mind')"); await settle(w, 14);
      const three = ["mind-extra-skills", "mind-extra-models", "mind-extra-fuel"].map(text);
      T.check("insights: " + name + " is three failures with Retry, never an empty state", three.every((t) => /^\s*Could not load .+Retry/.test(t)) && !/Error/.test(three.join()), three);
    }
    const v = d.getElementById("vitals-card");
    T.check("insights: Vitals nobody read shows no zero and no 'No turns recorded yet'", !!v && /Could not load vitals/i.test(v.textContent) &&
      !/No turns recorded yet/.test(v.textContent) && !v.querySelector(".vt-tile"), v && v.textContent);
    now.extra = { no_state: true, skills: [], models: [], fuel: [] };
    await w.mindExtras(); await settle(w, 12);
    T.check("insights: a Mac with no history yet is an empty state, not a failure", !/Could not load/.test(["mind-extra-skills", "mind-extra-models", "mind-extra-fuel"].map(text).join()));
  });

  // ---- fail-settings-17, placement-0, order and the rail ------------------------
  await scenario("shell", async () => {
    const hub = { order: ["markets"], model_online: true, widgets: {
      markets: { id: "markets", title: "Markets", data: { quotes: [{ symbol: "AAPL" }, { symbol: "NVDA" }] } } } };
    const w = await bootDashboard({ aux: ["expand.js", "aux_metrics.js", "aux_evals.js", "aux_advisor.js", "aux_hfhub.js", "aux_settings_shell.js"], before: noToast, routes: {
      "/api/capabilities": CAPS, "/api/hub": hub, "/api/mind_extra": { no_state: true },
      "/api/version": { ok: true, version: "1.4.0" } } });
    const d = w.document;
    w.__run("setView('mind')"); await settle(w, 14);

    const known = w.settingsSourceTexts({ markets: hub.widgets.markets }, null);
    const all = Object.keys(known).map((k) => known[k]);
    T.check("sources: the row states what is configured", all.some((t) => t === "AAPL, NVDA"), all);
    T.check("sources: a source whose widget is off says so", all.some((t) => /is not on your Hub$/.test(t)), all);
    w.settingsShow("sources"); await settle(w);
    const opened = []; w.openPop = (id) => opened.push(id);
    const edit = d.querySelector("#set-sources #set-src-stocks button");
    w.__click(edit); await settle(w);
    T.check("sources: Edit opens that source's editor", opened.join() === "markets" && /Edit/.test(edit.textContent) && !!edit.getAttribute("aria-label"), opened);
    T.check("sources: one card of rows", d.querySelectorAll("#sec-sources .set-body>*:not(.set-empty):not([data-legacy-slot])").length === 1,
      Array.from(d.querySelectorAll("#sec-sources .set-body>*")).map((x) => x.className + "#" + x.id));

    const order = Array.from(d.querySelectorAll("#sec-models .set-body>.card")).map((c) => c.id);
    T.check("order: Models follows the shell's table, not the load order",
      order.filter((i) => /advisor|hfhub|evals/.test(i)).join() === "mind-extra-advisor,mind-extra-hfhub,mind-extra-evals", order);

    // a search hit lands on its card
    const view = d.getElementById("view-mind"), evals = d.getElementById("mind-extra-evals");
    evals.__rect = { left: 0, top: 900, width: 600, height: 300 };
    const s = d.getElementById("set-search"), hits = d.getElementById("set-hits");
    s.focus(); s.value = "evals"; s.dispatchEvent(new w.Event("input", { bubbles: true })); await settle(w);
    const opt = Array.from(hits.querySelectorAll(".set-hit"));
    T.check("search: a listbox under a combobox", s.getAttribute("role") === "combobox" && s.getAttribute("aria-expanded") === "true" && opt.length > 0 && opt.every((o) => o.getAttribute("role") === "option"), opt.map((o) => o.textContent));
    w.__click(opt[0]); await settle(w);
    T.check("search: a hit opens the panel and flashes the card itself", !d.getElementById("sec-models").hidden && evals.classList.contains("set-flash"), w.location.hash);
    s.value = "zzqq"; s.dispatchEvent(new w.Event("input", { bubbles: true })); await settle(w);
    T.check("search: no match is a status, not an option", !hits.querySelector("[role=option]") && !!hits.parentNode.querySelector("[role=status]"));

    view.scrollTop = 700;
    w.settingsShow("insights"); await settle(w);
    T.check("shell: another panel starts at the top", view.scrollTop === 0, view.scrollTop);

    const g = Array.from(d.querySelectorAll("#set-glance [data-glance]"));
    T.check("overview: a row that has a card names it", g.length > 0 && g.some((r) => r.getAttribute("data-card")), g.map((r) => r.getAttribute("data-card")));

    // the rail: one tab stop, arrows move focus only
    const items = Array.from(d.querySelectorAll("#set-nav .set-item, .set-nav .set-item")).filter((x, i, a) => a.indexOf(x) === i);
    T.check("rail: one tab stop, on the open panel", items.filter((i) => i.getAttribute("tabindex") === "0").length === 1);
    const on = items.find((i) => i.getAttribute("tabindex") === "0"); on.focus();
    const sec = d.querySelector("#set-panels .set-panel:not([hidden])");
    w.__key(on, "End"); await settle(w, 2);
    T.check("rail: End moves focus and opens nothing", d.activeElement === items[items.length - 1] && d.querySelector("#set-panels .set-panel:not([hidden])") === sec, d.activeElement && d.activeElement.textContent);
  });

  // ---- evals and the advisor ------------------------------------------------
  await scenario("cards", async () => {
    const now = { ev: { __status: 500, body: { error: "lab" } } };
    const w = await bootDashboard({ aux: ["aux_evals.js", "aux_settings_shell.js"], before: noToast, routes: { "/api/capabilities": CAPS, "/api/evals": () => now.ev } });
    const d = w.document;
    w.__run("setView('mind')"); await settle(w, 14);
    const c = d.getElementById("mind-extra-evals");
    T.check("evals: a 500 is a failed read with Retry, not an empty history", /Could not load the test results/.test(c.textContent) && !/NaN/.test(c.textContent) && !!c.querySelector('[data-act="reload"]'), c.textContent.slice(0, 200));
  });

  T.done();
})();
