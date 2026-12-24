// Reaudit 2026-12-21, key "c-settings" — what the last round left open on the
// Settings pages:
//   * Data & Sources names the feeds and coins that are SET, and only counts
//     what an older server shows
//   * after Retry, a save or a jump, the keyboard is on the control, its card's
//     heading or the panel's rail item, never on the page's body
//   * Evals: a refused save says why beside its control; the range is keyboard
//     operable; a 30/60-day Fuel or Model Mix that was not read is a failure
//   * Vitals never shows one range's figures under the other
//   * no raw exception name; dates "Dec 20, 4:10 PM" with the year when not this one
//
// The REAL index.html and aux_*.js on the mini DOM; every request is answered
// by a route table.
"use strict";
const fs = require("fs"), path = require("path");
const { bootDashboard, harness } = require("./_a11y_dom.js");
const T = harness("reaudit c-settings");
const src = (f) => fs.readFileSync(path.join(__dirname, "../../../dashboard", f), "utf8");
const settle = async (w, n) => { for (let i = 0; i < (n || 8); i++) await w.__tick(); };
const fail = (status, error) => ({ __status: status, body: { ok: false, error: error } });
const DEAD = { __reject: "network down" };
const CAPS = { skills: { total: 1, categories: [], items: [] }, memory: { count: 0, facts: [] }, insights: { sessions: 1, tool_calls: 1, platforms: [], daily: [] } };
const noToast = (w) => { delete w.toast; };
const at = (w) => { const a = w.document.activeElement; return a ? a.tagName + "." + a.className + "#" + a.id : "none"; };
async function scenario(name, fn) {
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}

(async function main() {
  // ---- Data & Sources --------------------------------------------------------
  await scenario("sources", async () => {
    const w = await bootDashboard({ aux: ["aux_settings_shell.js"], before: noToast, routes: { "/api/capabilities": CAPS } });
    const say = (rss, coins) => { const t = w.settingsSourceTexts({ rss: { data: rss }, crypto: { data: { coins: coins } } }, null); return [t["set-src-feeds"], t["set-src-coins"]]; };
    const ITEMS = [{ title: "a", source: "theverge.com" }, { title: "b", source: "theverge.com" }];
    let r = say({ items: ITEMS, feeds: ["arstechnica.com", "theverge.com"] }, [{ id: "bitcoin", price: 1 }, { id: "not-a-coin", price: null }]);
    T.check("sources: the feeds that are set, one with no story included", r[0] === "arstechnica.com, theverge.com", r);
    T.check("sources: the coins that are set, one with no price included", r[1] === "Bitcoin, Not a coin", r);
    r = say({ items: ITEMS }, [{ id: "bitcoin", price: 1 }]);
    T.check("sources: an older server's stories are counted, never passed off as the list", r[0] === "2 stories on the Hub now", r);
    T.check("sources: ...and so are its coins", r[1] === "1 coin on the Hub now", r);
    T.check("sources: a failed fetch still names the feeds", say({ items: [], feeds: ["theverge.com"], error: "Could not load the news feed" }, [])[0] === "theverge.com");
    T.check("sources: ...and without the list could not be read", say({ items: [], error: "Could not load the news feed" }, [])[0] === "Could not read");
    T.check("sources: no feed set says that", say({ items: [], feeds: [] }, [])[0] === "No feeds set");
  });

  // ---- focus in the shell ------------------------------------------------------
  await scenario("shell focus", async () => {
    const now = { claude: DEAD, caps: fail(500, "RuntimeError: boom") };
    const w = await bootDashboard({ aux: ["aux_settings_shell.js"], before: noToast, routes: {
      "/api/capabilities": () => now.caps, "/api/claude/escalate": () => now.claude, "/api/version": { ok: true, version: "1.4.0" } } });
    const d = w.document;
    w.__run("setView('mind')"); await settle(w, 14);
    const box = Array.from(d.querySelectorAll("#set-panels .set-empty [data-set-retry]")).find((b) => !b.hidden);
    const panel = box.closest(".set-panel");
    w.settingsShow(panel.id); box.focus(); w.__click(box); await settle(w, 14);
    T.check("retry: an empty panel's Retry leaves the keyboard on its heading", d.activeElement === panel.querySelector(".set-head h2"), at(w));

    const rt = d.getElementById("set-esc-retry"), tog = d.getElementById("set-esc-tog");
    w.settingsShow("sec-bridge"); rt.focus(); w.__click(rt); await settle(w, 12);
    T.check("escalation: a Retry that fails again keeps the focus, ready to press", d.activeElement === rt && !rt.hidden && !rt.disabled && !rt.hasAttribute("aria-disabled"), at(w));
    now.claude = { enabled: false };
    w.__click(rt); await settle(w, 12);
    T.check("escalation: ...and one that reads hands it to the switch", d.activeElement === tog && rt.hidden, at(w));

    now.caps = CAPS;
    w.settingsShow("sec-overview"); await settle(w, 14);
    const row = d.querySelector('#set-glance [data-glance="version"]');
    row.focus(); w.__click(row); await settle(w);
    T.check("overview: a row pressed from the keyboard goes on from the rail item it opened",
      d.activeElement === d.querySelector('.set-item[data-sec="sec-system"]'), at(w));
  });

  // ---- evals --------------------------------------------------------------------
  await scenario("evals", async () => {
    const EV = { ok: true, can_run: true, cases_total: 9, settings: { enabled: false, at_hour: 13, at_minute: 0, days: 1, require_ac: true, wake_if_ac: false },
      history: [], results: [{ case: "x", label: "X", passed: false, error: true, detail: "URLError: refused" }],
      last: { id: 1, ts: Date.now() / 1000 - 60, total: 1, passed: 0, errors: 1, trigger: "manual", error: "HTTPError: 500" } };
    const now = { ev: fail(500, "lab"), post: DEAD };
    const w = await bootDashboard({ aux: ["aux_evals.js", "aux_settings_shell.js"], before: noToast, routes: {
      "/api/capabilities": CAPS, "/api/evals": () => now.ev, "/api/evals/settings": () => now.post, "/api/evals/run": () => now.post } });
    const d = w.document, card = () => d.getElementById("mind-extra-evals"), q = (s) => card().querySelector(s);
    w.__run("setView('mind')"); await settle(w, 14); w.settingsShow("sec-models"); await settle(w);
    q('[data-act="reload"]').focus(); w.__click(q('[data-act="reload"]')); await settle(w, 10);
    T.check("evals: Retry that fails leaves the keyboard in the card", card().contains(d.activeElement), at(w));
    now.ev = EV; w.__click(q('[data-act="reload"]')); await settle(w, 10);
    T.check("evals: ...and one that reads leaves it on the heading", d.activeElement === q("h2") && !!q(".evseg"), at(w));
    T.check("evals: no exception name in a case or the last run", !/Error\b/.test(card().textContent) && /no connection/.test(card().textContent), card().textContent.slice(0, 600));

    // the range, the cases and the schedule are behind the chevron
    q(".set-chev").focus(); w.__click(q(".set-chev")); await settle(w);
    T.check("evals: the chevron opens its fold, says so and keeps the keyboard", !q(".set-fold").hidden && q(".set-chev").getAttribute("aria-expanded") === "true" && d.activeElement === q(".set-chev"), at(w));
    const seg = () => Array.from(card().querySelectorAll(".evseg b"));
    T.check("evals: the range is a named group of Tab stops with a pressed state", q(".evseg").getAttribute("role") === "group" && !!q(".evseg").getAttribute("aria-label") &&
      seg().every((b) => b.getAttribute("role") === "button" && b.tabIndex === 0) && seg().map((b) => b.getAttribute("aria-pressed")).join() === "true,false,false");
    seg()[1].focus(); w.__key(seg()[1], "Enter", { repeat: true }); await settle(w);
    T.check("evals: a held Enter does nothing", seg()[0].getAttribute("aria-pressed") === "true");
    w.__key(seg()[1], "Enter"); await settle(w);
    T.check("evals: Enter switches it and keeps the focus on it", seg()[1].getAttribute("aria-pressed") === "true" && d.activeElement === seg()[1], at(w));

    for (const [name, ans, why] of [["no answer", DEAD, "Not saved: the dashboard did not answer"], ["a raw exception", fail(500, "OSError: [Errno 28] No space"), "Not saved: the dashboard hit an error"], ["a reason", fail(400, "days must be a whole number"), "Not saved: days must be a whole number"]]) {
      now.post = ans; q('[data-act="enabled"]').focus(); w.__click(q('[data-act="enabled"]')); await settle(w);
      const err = q('.evrow [role="alert"]');
      T.check("evals, " + name + ": the switch is back, with the reason in its own row", q('[data-act="enabled"]').getAttribute("aria-checked") === "false" &&
        !!err && err.textContent === why && err.closest(".evrow").contains(q('[data-act="enabled"]')), err && err.textContent);
      T.check("evals, " + name + ": ...and the keyboard still on it", d.activeElement === q('[data-act="enabled"]'), at(w));
    }
    const time = q('[data-k="time"]'); time.focus(); time.value = "07:00"; now.post = DEAD;
    time.dispatchEvent(new w.Event("change", { bubbles: true })); time.blur(); await settle(w);
    T.check("evals: a refused time shows the stored one and says why beside it", q('[data-k="time"]').value === "13:00" && q('.evrow [role="alert"]').closest(".evrow").contains(q('[data-k="time"]')));
    now.post = { ok: true, settings: Object.assign({}, EV.settings, { enabled: true }) };
    w.__click(q('[data-act="enabled"]')); await settle(w);
    T.check("evals: a save that lands takes the reason away", !q('.evrow [role="alert"]') && q('[data-act="enabled"]').getAttribute("aria-checked") === "true");
    now.post = DEAD; q('[data-act="run"]').focus(); w.__click(q('[data-act="run"]')); await settle(w);
    T.check("evals: a run that did not start says so beside its button, which keeps the focus",
      q('.set-one [role="alert"]').textContent === "Did not start: the dashboard did not answer" && d.activeElement === q('[data-act="run"]'), at(w));

    const H = w.hermesEvals, ts = (y, m, day) => new Date(y, m, day, 16, 10).getTime() / 1000, base = new Date(2026, 11, 21, 18, 0).getTime();
    T.check("evals: dates are 'Dec 3, 4:10 PM', with the year when it is not this one", H.when(ts(2026, 11, 3), base).replace(/\s/g, " ") === "Dec 3, 4:10 PM" &&
      H.when(ts(2025, 11, 3), base).replace(/\s/g, " ") === "Dec 3, 2025, 4:10 PM", [H.when(ts(2026, 11, 3), base), H.when(ts(2025, 11, 3), base)]);
  });

  // ---- Fuel and Model Mix, 30 and 60 days ----------------------------------------
  await scenario("mind drill", async () => {
    const days = (n) => Array.from({ length: n }, (_, i) => ({ d: "2026-12-" + String(i % 28 + 1).padStart(2, "0"), in_tok: 5, out_tok: 5 }));
    const good = { days: 30, tokens_by_day: days(30), model_mix: [{ name: "m", sessions: 2 }], busiest_day: null };
    const now = { drill: good };
    const w = await bootDashboard({ aux: ["expand.js", "aux_mind_drill.js", "aux_settings_shell.js"], before: noToast, routes: {
      "/api/capabilities": CAPS, "/api/mind_extra": { skill_usage: [], model_mix: [{ name: "m", sessions: 2 }], tokens_by_day: days(14) }, "/api/mind_drill": () => now.drill } });
    const d = w.document, card = (k) => d.getElementById("mind-extra-" + k), b30 = (k) => card(k).querySelector('.mdr-seg b[data-days="30"]');
    w.__run("setView('mind')"); await settle(w, 14); w.settingsShow("sec-insights"); await settle(w);
    now.drill = Object.assign({}, good, { tokens_by_day: days(30).map((x) => ({ d: x.d, in_tok: 0, out_tok: 0 })), model_mix: [], tokens_error: "OperationalError: locked", model_mix_error: "OperationalError: locked" });
    for (const k of ["fuel", "models"]) {
      w.__key(b30(k), "Enter"); await settle(w, 10);
      const body = card(k).querySelector(".body");
      T.check(k + ": a window whose numbers were not read is a failure with Retry, not an empty one", /^Could not load the 30-day view/.test(body.textContent) && !!body.querySelector("button"), body.textContent);
      T.check(k + ": ...and the head no longer quotes the last window", card(k).querySelector("h2 .tiny").textContent === "", card(k).querySelector("h2 .tiny").textContent);
      const rb = body.querySelector("button"); rb.focus(); w.__click(rb); await settle(w, 10);
      T.check(k + ": a Retry that fails again has the focus", d.activeElement === body.querySelector("button"), at(w));
    }
    now.drill = good;
    card("fuel").querySelector(".body button").focus(); w.__click(card("fuel").querySelector(".body button")); await settle(w, 10);
    T.check("fuel: it is asked for again, not answered from the failed read; the focus is on the heading",
      !card("fuel").querySelector(".mx-fail") && !!card("fuel").querySelector(".mx-chart") && d.activeElement === card("fuel").querySelector("h2"), at(w));
    now.drill = { days: 60, no_state: true, error: "state.db unavailable", tokens_by_day: [], model_mix: [] };
    w.__click(card("fuel").querySelector('.mdr-seg b[data-days="60"]')); await settle(w, 10);
    T.check("fuel: a Mac with no history yet is an empty state, not a failure", !card("fuel").querySelector(".mx-fail"), card("fuel").querySelector(".body").textContent);
  });

  // ---- Vitals ----------------------------------------------------------------------
  await scenario("vitals", async () => {
    const now = { m: { ok: true, turns: { n: 2, ttft_ms: { p50: 900, p95: 1400 } }, model: { last_load: { ms: 30000, trigger: "wake", ts: new Date(2025, 0, 5, 16, 10).getTime() / 1000 } } } };
    const w = await bootDashboard({ aux: ["aux_metrics.js", "aux_settings_shell.js"], before: noToast, routes: { "/api/capabilities": CAPS, "/api/metrics": () => now.m } });
    const d = w.document, vt = () => d.getElementById("vitals-card"), note = () => vt().querySelector("#vt-note");
    w.__run("setView('mind')"); await settle(w, 14); w.settingsShow("sec-insights"); await w.vitalsRefresh(); await settle(w);
    T.check("vitals: a load on another day carries its date", /wake · Jan 5, 2025, 4:10 PM/.test(vt().textContent), vt().textContent);
    now.m = fail(500, "KeyError: 'n'");
    await w.vitalsRefresh(); await settle(w);
    T.check("vitals: a failed poll keeps the figures of the range they belong to", vt().querySelectorAll(".vt-tile").length > 0 && !note().hidden && note().getAttribute("role") === "alert");
    w.__click(vt().querySelector('#vt-seg b[data-win="7d"]')); await settle(w, 10);
    T.check("vitals: ...but 7d never stands over the 24h figures", vt().querySelectorAll(".vt-tile").length === 0 && vt().querySelector("#vt-sub").textContent === "", vt().textContent);
    note().querySelector("button").focus(); w.__click(note().querySelector("button")); await settle(w, 10);
    T.check("vitals: a Retry that fails keeps the focus", d.activeElement === note().querySelector("button") && !note().querySelector("button").hasAttribute("aria-disabled"), at(w));
    now.m = { ok: true, turns: { n: 1 }, persist_error: "OperationalError: disk I/O error" };
    w.__click(note().querySelector("button")); await settle(w, 10);
    T.check("vitals: ...and one that reads hands it to the heading", d.activeElement === vt().querySelector("h2") && vt().querySelectorAll(".vt-tile").length > 0, at(w));
    T.check("vitals: figures that are not kept say so without sqlite's words", note().textContent === "New measurements are not being saved to disk" && !note().hasAttribute("role"), note().textContent);
  });

  // ---- Browse Hugging Face -----------------------------------------------------------
  await scenario("hfhub", async () => {
    const now = { insp: fail(502, "could not reach Hugging Face (URLError)") };
    const w = await bootDashboard({ aux: ["aux_hfhub.js", "aux_settings_shell.js"], before: noToast, routes: { "/api/capabilities": CAPS, "/api/models/hf/inspect": () => now.insp } });
    const d = w.document, card = () => d.getElementById("mind-extra-hfhub");
    w.__run("setView('mind')"); await settle(w, 14); w.settingsShow("sec-models"); await settle(w);
    const inp = card().querySelector(".hfx-q"); inp.value = "org/name"; w.__key(inp, "Enter"); await settle(w, 10);
    const retry = () => card().querySelector('[data-hfx="retry"]');
    T.check("hfhub: the reason in the owner's words", card().querySelector(".hfx-fail span").textContent === "Could not check this repo: no connection", card().textContent.slice(0, 900));
    retry().focus(); w.__click(retry()); await settle(w, 10);
    T.check("hfhub: Retry that fails has the focus", d.activeElement === retry(), at(w));
    now.insp = { ok: true, verdict: "ok", sha: "a".repeat(40), facts: { model_type: "qwen", updated: (new Date().getFullYear() - 1) + "-03-05T12:00:00Z" } };
    w.__click(retry()); await settle(w, 10);
    T.check("hfhub: ...and one that answers leaves it on the repo's row", d.activeElement === card().querySelector(".hfx-row"), at(w));
    const y = new Date().getFullYear(), it = (iso) => w.hermesHF._itemHTML({ id: "o/n", updated: iso });
    T.check("hfhub: a date carries its year only when it is not this one", it(y + "-03-05T12:00:00Z").indexOf("updated Mar 5<") > 0 && it((y - 1) + "-03-05T12:00:00Z").indexOf("updated Mar 5, " + (y - 1)) > 0);
  });

  // ---- 40 px targets on the bordered 32 px buttons --------------------------------------
  for (const [f, re] of [["aux_advisor.js", /\.adv-b::after,[^\n]*inset:-5px 0\}/], ["aux_hfhub.js", /\.hfx-acts button::after\{[^\n]*inset:-5px 0\}/],
    ["aux_evals.js", /button\.evb::after\{[^\n]*inset:-5px 0\}/], ["aux_promotion.js", /\.pro-drill::after\{[^\n]*inset:-5px -4px\}/]])
    T.check(f + ": the target reaches 40px past the 1px border", re.test(src(f)));

  T.done();
})();
