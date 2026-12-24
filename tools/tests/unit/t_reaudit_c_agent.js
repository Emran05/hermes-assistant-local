// t_reaudit_c_agent.js — re-audit 2026-12-21, the loose ends of the Agent page
// and of Settings' Context & compaction card:
//   * a compression read that failed says why and offers Retry; it is read
//     again by Retry and by the next visit, and the focus stays in the card
//   * a refused save keeps what was typed and names the setting by its label
//   * an approval in another conversation is reached from the status line
//   * only a card that waits is "Waiting for approval", not a status that
//     mentions one
//   * the Screen rail does not turn a failed read into "No captures yet"
//   * the Flight Recorder shows no raw exception, and its retention select
//     keeps the focus through a save
//
// Runs the REAL index.html with the REAL aux modules in the mini DOM
// (_a11y_dom.js); no dashboard.
"use strict";
const { bootDashboard: bootPage, computedValue, harness } = require("./_a11y_dom.js");
const T = harness("reaudit c-agent");
const boot = (aux, routes, o) => bootPage(Object.assign({ aux: aux, routes: routes || {}, before: function (w) { delete w.toast; } }, o || {}));
async function scenario(name, fn) {
  console.log(name);
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}
async function fire(w, ms) {
  const due = w.__timers.filter((t) => t.ms === ms);
  due.forEach((t) => { w.__timers.splice(w.__timers.indexOf(t), 1); });
  due.forEach((t) => t.fn.apply(null, t.args));
  await w.__tick();
}
const settle = async (w) => { for (let i = 0; i < 6; i++) await w.__tick(); };
const DEAD = { __reject: "network down" };
const fail = (status, body) => ({ __status: status, body: body });
const EXC = /\w(?:Error|Exception)\b|internal:/;
const css = (w, el, p, pseudo) => { const r = computedValue(w, el, p, pseudo || null, { width: 1440 }); return r ? r.value : "(unset)"; };

const CX = {
  ok: true, values: { threshold: 0.5, target_ratio: 0.2, protect_last_n: 20, protect_first_n: 3 },
  limits: { threshold: { min: 0.1, max: 0.95 }, target_ratio: { min: 0.05, max: 0.9 }, protect_last_n: { min: 1, max: 200 }, protect_first_n: { min: 0, max: 50 } },
  window: 65536, applies_to: "new conversations", aux: { effective: "the main model", inherits_main: true }
};
const OLD = 1766300000;   // Dec 21, 2025: always a past year
const TURNS = { ok: true, turns: [{ epoch: OLD, lane: "chat", prompt_tokens: 24000, cached_tokens: 23000, cached_pct: 95.8, prefill_s: 1.2, generated_tokens: 80 }] };

(async function main() {
  await scenario("Context & compaction: a read that failed", async function () {
    const now = { cx: DEAD, recent: TURNS, post: null }, posts = [];
    const w = await boot(["aux_settings_shell.js", "aux_context.js"], {
      "/api/context/compression": (u, i) => { if (i && i.method === "POST") { posts.push(JSON.parse(i.body)); return now.post; } return now.cx; },
      "/api/context/recent": () => now.recent
    });
    const d = w.document, card = () => d.getElementById("mind-extra-context"), txt = () => Array.from(card().children).filter((x) => x.tagName !== "STYLE").map((x) => x.textContent).join("");
    const btn = (a) => card().querySelector('button[data-act="' + a + '"]');
    w.__run("setView('mind')"); await settle(w); await w.mindExtras(); w.settingsShow("sec-models"); await settle(w);
    const line = () => (card().querySelector(".set-row-err") || {}).textContent || "";
    T.check("no answer: said once, with Retry", txt() === "Long conversationsCould not load this setting: the dashboard did not answerRetry" && !!btn("retry"), txt());
    T.check("...as an alert, and nothing else is drawn as if it were known", card().querySelector(".set-row-err").getAttribute("role") === "alert" && !card().querySelector("input,[role=radio],.set-chev") && !/Loading/.test(txt()), txt());

    for (const [how, body, want] of [
      ["a 500 without ok:false", { error: "internal: KeyError" }, "not available"],
      ["the server's own 500", { ok: false, error: "could not read the compression settings — KeyError: 'compression'" }, "not available"],
      ["a timeout", { ok: false, error: "TimeoutExpired: 5 s" }, "timed out"]]) {
      now.cx = fail(500, body); btn("retry").focus(); btn("retry").click();
      T.check(how + ": Loading while it is read again", /Loading…/.test(txt()) && !btn("retry"), txt());
      await settle(w);
      T.check(how + ": the reason in words", line() === "Could not load this setting: " + want && !!btn("retry") && !EXC.test(txt()), line());
      T.check(how + ": the focus is on the new Retry", d.activeElement === btn("retry"), d.activeElement && d.activeElement.outerHTML.slice(0, 160));
    }

    now.cx = CX; btn("retry").focus(); btn("retry").click(); await settle(w);
    T.check("Retry reads the settings, and the failure is gone", card().querySelectorAll("input[data-k]").length === 4 && !card().querySelector(".cxfail,.set-row-err"), txt().slice(0, 200));
    T.check("...the focus is on the card's heading, not on the page", d.activeElement === card().querySelector("h2") && d.activeElement.getAttribute("tabindex") === "-1", d.activeElement && d.activeElement.tagName);

    now.cx = DEAD; w.hermesContext.state.data = null; w.hermesContext.state.loaded = false; await w.mindExtras(); await settle(w);
    T.check("(setup) failed again", !!btn("retry"));
    now.cx = CX; await w.mindExtras(); await settle(w);
    T.check("the next visit to Settings reads it again by itself", card().querySelectorAll("input[data-k]").length === 4 && !btn("retry"), txt().slice(0, 200));

    btn("more").click();                    // the fields and the turns are behind the chevron
    now.recent = fail(500, { error: "internal: OSError" }); w.hermesContext.state.recent = null; await w.mindExtras(); await settle(w);
    T.check("recent turns: a failed read is not 'none logged yet'", /Could not load the recent turns: not available/.test(txt()) && !/No model requests/.test(txt()) && card().querySelectorAll("input[data-k]").length === 4, txt().slice(-500, -300));
    now.recent = TURNS; btn("retry-recent").click(); await settle(w);
    T.check("...and its Retry brings the table", !!card().querySelector("table.cxt") && !btn("retry-recent"));
    const cell = card().querySelector("table.cxt tbody td").textContent;
    T.check("an older turn carries its date", /^Dec 2\d, 2025, \d{1,2}:\d\d [AP]M/.test(cell), cell);

    const inp = card().querySelector('input[data-k="protect_last_n"]'); inp.value = "900"; inp.oninput();
    now.post = fail(400, { ok: false, error: "protect_last_n must be between 1 and 200" });
    btn("apply").focus(); btn("apply").click(); await settle(w);
    const er = card().querySelector('.set-one [role="alert"]');
    T.check("the reason stands beside Apply too, announced once", card().querySelectorAll('[role="alert"]').length === 1 && !!er && card().querySelector(".set-fold .cxerr").textContent === er.textContent, er && er.textContent);
    T.check("a refused save says so by the setting's name", !!er && /^Not saved: /.test(er.textContent) && !/protect_last_n/.test(er.textContent) && /between 1 and 200/.test(er.textContent), er && er.textContent);
    T.check("...keeps what was typed", card().querySelector('input[data-k="protect_last_n"]').value === "900" && posts[0].protect_last_n === 900, posts);
    T.check("...and the focus is on Apply again", d.activeElement === btn("apply"), d.activeElement && d.activeElement.outerHTML.slice(0, 160));
    now.post = DEAD; btn("apply").click(); await settle(w);
    T.check("no answer reads as that", card().querySelector(".cxerr").textContent === "Not saved: the dashboard did not answer", card().querySelector(".cxerr").textContent);
    T.check("American spelling, percent without a space", !/ummaris/.test(txt()) && w.hermesContext.pct(96) === "96%" && !/\d %/.test(txt()), txt().match(/.{20}ummaris.{10}|\d %/));
    T.check("the section heading is 13px/500 and the footer keeps a measure",
      css(w, card().querySelector("h3.cxh"), "font-size") === "13px" && css(w, card().querySelector("h3.cxh"), "font-weight") === "500" && css(w, card().querySelector(".cxfoot .cxm"), "max-width") === "72ch");
    T.check("no page error", !w.__errors.length, w.__errors.map(String));
  });

  const poll = (o) => Object.assign({ ok: true, state: "running", text: "", status: "", approval: null, done: false, reply: "", err: false, persisted: true, deep: null }, o);
  const DONE = { state: "done", done: true, text: "Done.", reply: "Done." };
  const AP = { approval_id: "a1", command: "rm -rf ~/Downloads/old", description: "recursive delete" };

  await scenario("an approval in another conversation", async function () {
    const jobs = { j1: poll({ text: "Working" }), j2: poll({ state: "approval", approval: AP }) };
    const w = await boot(["aux_agent.js"], { "/api/chat/poll": (u) => jobs[/job=(\w+)/.exec(u)[1]] });
    const d = w.document, s1 = d.getElementById("ag-s1"), s2 = d.getElementById("ag-s2");
    w.__run("setView('agent')"); await w.__tick();
    w.__run("session='chat-a'"); w.__run("streamJob('j2',null,'chat-b')"); await w.__tick(); await fire(w, 700);
    const b = s2.querySelector("button");
    T.check("the line's detail is a real button", s1.textContent === "Waiting for approval" && !!b && b.getAttribute("type") === "button" && b.textContent === "in another conversation" && s2.textContent === "in another conversation", s2.outerHTML);
    T.check("...with a 40px target the line does not cut", css(w, b, "inset", "::after") === "-12px -8px" && ["visible", "(unset)"].indexOf(css(w, s2, "overflow")) >= 0, [css(w, b, "inset", "::after"), css(w, s2, "overflow")]);
    b.focus(); await fire(w, 700); await fire(w, 700);
    T.check("...the same one on every poll, the focus with it", s2.querySelector("button") === b && d.activeElement === b);
    b.click(); await settle(w);
    T.check("it opens that conversation", w.__run("session") === "chat-b", w.__run("session"));
    T.check("...where the line leads to the card, and the message box has the keyboard",
      s2.textContent === "an action needs your answer" && !!s2.querySelector("button") && d.activeElement === d.getElementById("input"), [s2.outerHTML, d.activeElement && d.activeElement.id]);
    T.check("...and the keyboard is in the message box", d.activeElement === d.getElementById("input"), d.activeElement && d.activeElement.id);
    jobs.j2 = poll({ status: "an approval timed out unanswered — the command was not run" }); await fire(w, 700);
    T.check("a status that only mentions an approval does not wait for one", s1.textContent !== "Waiting for approval" && d.getElementById("agent-hero").getAttribute("data-sig") !== "await", s1.textContent);
    jobs.j2 = poll(DONE); await fire(w, 700);
    T.check("no page error", !w.__errors.length, w.__errors.map(String));
  });

  await scenario("the Screen rail when a read fails", async function () {
    const now = { shots: DEAD, tl: DEAD };
    const w = await boot(["aux_agent.js", "aux_desktop.js"], { "/api/desktop/shots": () => now.shots, "/api/desktop/timeline": () => now.tl });
    const d = w.document, pane = () => d.getElementById("rail-screen"), mount = async () => { await w.__agentTest.mountScreenRail(true); await settle(w); };
    w.__run("setView('agent')"); await w.__tick(); d.querySelector('#agent-rail .railtabs b[data-rail="screen"]').click(); await mount();
    T.check("no 'No captures yet', no missing grant: it could not be read", /Could not load the captures: the dashboard did not answer/.test(pane().textContent) && !/No captures yet|not granted/.test(pane().textContent), pane().textContent.slice(0, 300));
    T.check("...the same for the activity", /Could not load the activity/.test(pane().textContent) && !/No desktop-control actions/.test(pane().textContent));
    const again = d.getElementById("desk-refresh"); T.check("the button beside it is Retry", again.textContent === "Retry", again.textContent);
    now.shots = { ok: true, shots: [{ name: "shot-1.jpg", ts: OLD, thumb: "data:image/jpeg;base64,AA==" }], count: 1, capturable: true, err: "", note: "" }; now.tl = { ok: true, available: true, rows: [] };
    again.focus(); again.onclick(); await settle(w);
    T.check("Retry shows them, and the redrawn button keeps the focus", !!d.getElementById("desk-full") && d.activeElement === d.getElementById("desk-refresh") && d.activeElement !== again && d.activeElement.textContent === "Refresh", d.activeElement && d.activeElement.outerHTML.slice(0, 160));
    now.shots = DEAD; await mount();
    T.check("a later failure keeps the frame and says so", !!d.getElementById("desk-full") && /Could not refresh the captures/.test(pane().textContent), pane().textContent.slice(0, 300));
    now.shots = { ok: true, shots: [], count: 0, capturable: true, err: "TimeoutExpired: Command 'screencapture' timed out after 8 seconds", note: "" }; await mount();
    T.check("no raw exception on the card", /The capture timed out/.test(pane().textContent) && !/Expired/.test(pane().textContent), pane().textContent.slice(0, 300));
  });

  await scenario("the Flight Recorder's words", async function () {
    const now = { rec: DEAD, ret: { ok: true, retain_days: 90, total: 3, min_days: 14 }, post: null };
    const w = await boot(["aux_agent.js", "aux_recorder.js"], { "/api/recorder/retention": (u, i) => (i && i.method === "POST") ? now.post : now.ret, "/api/recorder": () => now.rec });
    const d = w.document, list = () => d.getElementById("rec-list");
    w.__run("setView('agent')"); d.getElementById("ag-railbtn").click(); await w.__tick(); await w.loadRecorder(); await settle(w);
    T.check("no answer", list().textContent === "Could not load the recorder: the dashboard did not answer. Trying again.", list().textContent);
    now.rec = { recorder_ok: false, error: "init: unable to open database file", actions: [] }; await w.loadRecorder(); await settle(w);
    const said = list().firstChild; T.check("a server failure without its internals", list().textContent === "Could not load the recorder: not available. Trying again." && said.getAttribute("role") === "alert", list().textContent);
    await w.loadRecorder(); await settle(w);
    T.check("...announced once, not on every poll", list().firstChild === said);
    now.rec = { recorder_ok: true, actions: [] }; await w.loadRecorder(); await settle(w);
    T.check("and the list replaces it", !/Could not load/.test(list().textContent), list().textContent);
    const reason = (t) => w.__run("recReason(" + JSON.stringify(t) + ")");
    T.check("the server's own sentence stays", reason("snapshot was pruned") === "snapshot was pruned" && reason("could not move file: [Errno 1] Operation not permitted: '/Users/me/a'") === "could not move file: Operation not permitted: '/Users/me/a'");
    T.check("raw ones do not", reason("internal: 'x'") === "not available" && reason("OperationalError: database is locked") === "not available" && reason("checkpoint driver: timed out after 60 s") === "timed out");
    T.check("a date is the same in every engine", /^Dec 2\d, 2025, \d{1,2}:\d\d [AP]M$/.test(w.__run("recClock(" + OLD + ")")), w.__run("recClock(" + OLD + ")"));

    const sel = () => d.getElementById("rec-retain-sel");
    T.check("(setup) the retention select", !!sel());
    sel().focus(); now.post = fail(500, { ok: false, error: "internal: PermissionError" });
    sel().value = "30"; sel().dispatchEvent(new w.Event("change")); await settle(w);
    const err = d.querySelector("#rec-retain .rr-note.bad");
    T.check("a refused save: the reason beside it, the stored value back", !!err && err.textContent === "Not saved: not available" && err.getAttribute("role") === "alert" && sel().querySelector("option[selected]").value === "90", err && err.outerHTML);
    T.check("...and the redrawn select has the focus", d.activeElement === sel(), d.activeElement && d.activeElement.outerHTML.slice(0, 120));
    T.check("no page error", !w.__errors.length, w.__errors.map(String));
  });

  await scenario("the clipboard sheet's words", async function () {
    const w = await boot(["aux_clip.js"], { "/api/clip/actions": { ok: true, order: ["summarize"], actions: { summarize: { label: "Summarize", opts: [] } }, defaults: {} }, "/api/clip/transform": fail(500, { ok: false, error: "internal: KeyError" }) });
    const d = w.document;
    w.navigator.clipboard = { readText: async () => "some text", writeText: async () => {} }; w.hermesClip.open(); await settle(w);
    d.querySelector("#clip-sheet .go").click(); await settle(w);
    const res = d.querySelector("#clip-sheet .res.err");
    T.check("no raw exception", !!res && res.textContent === "That did not work. Try again.", res && res.textContent);
    T.check("a 32px button has a 40px target", css(w, d.querySelector("#clip-sheet .go"), "inset", "::after") === "-5px 0");
  });
  T.done();
})();
