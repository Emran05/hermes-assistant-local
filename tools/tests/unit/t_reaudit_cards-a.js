// The re-audit of the Settings cards (Trust, Shortcuts, Network, GitHub,
// Google, Apple apps, Update, Config, Code graph, Traces, Health): a failed
// read is never drawn as an answer, a refused save says so beside its control,
// and the review sheet's refusal stands next to the buttons it is about. After
// a Retry or a save that redraws a card the keyboard is back on the control, or
// on the card's heading, and the page has not scrolled.
//
// The REAL aux files run on the mini DOM (_a11y_dom.js) against fake /api
// answers. No dashboard, no model, no network.
"use strict";
const fs = require("fs");
const path = require("path");
const { createWindow, harness } = require("./_a11y_dom.js");
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const T = harness("reaudit cards A");
const FAIL = { __status: 500, body: { ok: false, error: "ValueError: boom" } };
const DOWN = { __reject: "offline" };

const HTML = "<!doctype html><html><head></head><body><button id=\"tab-mind\" role=\"tab\" title=\"Settings\"><span class=\"lbl\">Settings</span></button>" +
  '<div id="view-mind"><section id="sec-connections"><div class="set-body"></div></section><section id="sec-github"><div class="set-body"></div></section>' +
  '<section id="sec-system"><div class="set-body"></div></section></div></body></html>';

function page(files, routes) {
  const w = createWindow({ html: HTML });
  w.__routes = Object.assign({}, routes);
  w.__defaultRoute = FAIL;
  w.confirm = function () { return true; };
  w.__toasts = [];
  w.toast = function (m) { w.__toasts.push(m); };
  for (const f of files) w.__run(fs.readFileSync(path.join(REPO, "dashboard", f), "utf8"), f);
  return w;
}
const card = (w, id) => w.document.getElementById("mind-extra-" + id);
const txt = (n) => (n ? String(n.textContent || "").replace(/\s+/g, " ").trim() : "");
async function open(w) { await w.mindExtras(); await w.__tick(12); }
async function press(w, el) { w.__click(el); await w.__tick(14); }
const posts = (w, p) => w.__fetches.filter((f) => f.url.split("?")[0] === p && f.init && f.init.method === "POST");
const active = (w) => w.document.activeElement;
// what a keyboard press does: the control has the focus when it is pressed
async function key(w, el) { el.focus(); await press(w, el); }
// every focus() the page makes, with its options (the mini DOM ignores them)
const FOCUS = [];
(function () {
  let p = Object.getPrototypeOf(createWindow({ html: HTML }).document.body);
  while (p && !Object.prototype.hasOwnProperty.call(p, "focus")) p = Object.getPrototypeOf(p);
  const real = p.focus;
  p.focus = function (o) { FOCUS.push({ el: this, still: !!(o && o.preventScroll === true) }); return real.call(this, o); };
})();
const still = () => FOCUS.length > 0 && FOCUS.every((f) => f.still);
async function scenario(name, fn) {
  try { await fn(); } catch (e) {
    T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | "));
  }
}

(async function main() {
  await scenario("network: switches that could not be read", async function () {
    const w = page(["aux_onboarding.js", "aux_network.js"], { "/api/network/last": { ok: true, last: {} } });
    await w.hermesNetwork.mount(); await w.__tick(12);
    let c = card(w, "network");
    const sw = () => Array.from(card(w, "network").querySelectorAll("table.onb-net input[type=checkbox]"));
    T.check("network: the card still lists its switches", sw().length > 3, sw().length);
    T.check("network: every unread switch is disabled", sw().every((i) => i.disabled));
    T.check("...and says it could not be read, not Off", /Could not read/.test(txt(c.querySelector("table.onb-net tbody"))) &&
      Array.from(c.querySelectorAll(".onb-net-ctl label")).every((l) => !/\bOff\b/.test(txt(l))));
    const rt = c.querySelector("[data-net-retry]");
    T.check("network: one Retry", !!rt && txt(rt) === "Retry");
    // MAJOR: the focus used to go to the first switch, screens further down
    rt.focus(); FOCUS.length = 0;
    await press(w, rt);
    T.check("network: a Retry that fails again keeps the keyboard on Retry", active(w) === card(w, "network").querySelector("[data-net-retry]") && still(),
      active(w).tagName);
    w.__routes["/api/watchtower"] = { ok: true, master: { briefings: true, news: false }, recent: [] };
    w.__routes["/api/claude/foryou"] = { ok: true, enabled: false };
    w.__routes["/api/claude/escalate"] = { ok: true, enabled: false };
    FOCUS.length = 0;
    await press(w, card(w, "network").querySelector("[data-net-retry]"));
    T.check("network: a good Retry focuses the card's heading, never a switch in the table", active(w) === card(w, "network").querySelector("h2") &&
      !FOCUS.some((f) => f.el.hasAttribute("data-pref")), active(w).tagName);
    T.check("...and never scrolls the page to it", still());
    c = card(w, "network");
    T.check("network: Retry reads them again and gives the switches back", sw().every((i) => !i.disabled) &&
      !c.querySelector("[data-net-retry]"));

    // a refused save: the reason stands in the row that was pressed
    w.__routes["/api/watchtower"] = function (url, init) {
      return init && init.method === "POST" ? FAIL : { ok: true, master: { briefings: true, news: false }, recent: [] };
    };
    const news = sw().filter((i) => !i.checked);
    const pressed = news[news.length - 1];
    const row = pressed.closest("tr");
    pressed.checked = true;
    pressed.dispatchEvent(new (require("./_a11y_dom.js").Event)("change", { bubbles: true }));
    await w.__tick(14);
    const err = card(w, "network").querySelector(".neterr-live");
    T.check("network: a refused switch explains itself in its own row", !!err && err.closest("tr") === row &&
      err.getAttribute("role") === "alert", err && txt(err));
    T.check("...and the switch is back where it was", pressed.checked === false);
    // the reason, when the server gave one; "nothing was switched" only when it
    // answered without one; and never when nothing came back
    const refuse = async function (ans) {
      w.__routes["/api/watchtower"] = function (url, init) {
        return init && init.method === "POST" ? ans : { ok: true, master: { briefings: true, news: false }, recent: [] };
      };
      const i = sw().filter((x) => x.getAttribute("data-pref") === "news")[0];
      i.checked = true;
      i.dispatchEvent(new (require("./_a11y_dom.js").Event)("change", { bubbles: true }));
      await w.__tick(14);
      return txt(card(w, "network").querySelector(".neterr-live"));
    };
    let said = await refuse({ __status: 503, body: { ok: false, error: "watchtower.json is unreadable; nothing was saved" } });
    T.check("network: a refused switch gives the server's reason", /: watchtower\.json is unreadable; nothing was saved\.$/.test(said), said);
    said = await refuse({ ok: false });
    T.check("network: ...or says nothing was switched when there is none", / — nothing was switched\.$/.test(said), said);
    said = await refuse(DOWN);
    T.check("network: no answer is not called 'nothing was switched'", /The dashboard did not answer/.test(said) && !/nothing was switched/.test(said), said);
    said = await refuse(FAIL);
    T.check("network: an exception's name is not shown", !/ValueError/.test(said) && /^Could not change /.test(said), said);
  });

  // one card, one Retry: failed again, then good. The focus and the card's node
  for (const [id, file, route, good, sel] of [
    ["appleapps", "aux_appleapps.js", "/api/apple_apps", { ok: true, apps: [] }, "[data-aa-retry]"],
    ["google", "aux_google.js", "/api/google/status", { ok: true, configured: false, connected: false }, "#gc-retry"],
    ["config", "aux_config.js", "/api/config/snapshot", { ok: true, file: { exists: true, path: "/Users/me/s.json", bytes: 10 }, drift: {} }, "#cf-retry"],
    ["graphify", "aux_graphify.js", "/api/graph/stats", { ok: true, available: true, nodes: 1, edges: 1, communities: 1 }, "[data-gfy-retry]"],
    ["doctor", "aux_doctor.js", "/api/doctor", { ok: true, generated: 1700000000, summary: { pass: 1 }, checks: [] }, "[data-retry]"],
    ["trace", "aux_trace.js", "/api/trace/summary", { ok: true, traces: 1, turns: 1 }, "[data-tr-retry]"],
    ["trust", "aux_trust.js", "/api/permissions", { ok: true, trusted: true, classes: [], recent: [] }, "#tp-retry"],
    ["shortcuts", "aux_shortcuts.js", "/api/shortcuts", { ok: true, available: true, shortcuts: [], pending: [], recent: [] }, "#sb-retry"],
    ["github", "aux_github.js", "/api/github/status", { ok: true, connected: false }, "[data-gh=\"reload\"]"]
  ]) {
    await scenario(id + ": focus after Retry", async function () {
      const w = page([file], { [route]: FAIL });
      await open(w);
      const c = card(w, id), rt = () => card(w, id).querySelector(sel);
      rt().focus(); FOCUS.length = 0;
      await press(w, rt());
      T.check(id + ": a Retry that fails again keeps the keyboard on Retry", !!rt() && active(w) === rt() && still(), active(w).tagName);
      w.__routes[route] = good;
      FOCUS.length = 0;
      await press(w, rt());
      T.check(id + ": a good Retry leaves it on the card's heading, page still", !rt() && active(w) === card(w, id).querySelector("h2") && still(),
        active(w).tagName);
      T.check(id + ": and the card is redrawn in place", card(w, id) === c);
      // a redraw nobody on this card asked for takes no focus
      const out = w.document.getElementById("tab-mind");
      out.focus();
      await open(w);
      T.check(id + ": opening Settings again takes no focus from elsewhere", active(w) === out);
    });
  }

  await scenario("an exception's name is not a reason", async function () {
    const w = page(["aux_appleapps.js"], { "/api/apple_apps": function (u, init) {
      return init && init.method === "POST" ? { ok: false, error: "could not save: OSError" }
        : { ok: true, apps: { reminders: true, calendar: true, notes: true }, reminders: true, calendar: true, notes: true, enabled: {} }; } });
    await open(w);
    const sw = card(w, "appleapps").querySelector(".aasw");
    T.check("appleapps: the card has its switches", !!sw);
    if (sw) {
      await press(w, sw);
      const t = txt(card(w, "appleapps"));
      T.check("appleapps: a refused save says so without the name", /Not saved: the dashboard hit an error\./.test(t) && !/OSError|not available/.test(t), t.slice(-200));
    }
  });

  await scenario("trust: refused clear and re-trust", async function () {
    const base = { ok: true, exists: true, trusted: true, sha: "s1", recent: [],
      classes: [{ id: "delete", label: "Delete files", risk: "high", tier: "ask", patterns: ["delete in root path"] }],
      patterns: { "delete in root path": "auto" } };
    let get = base, post = { ok: false, error: "The policy file is read only." };
    const w = page(["aux_trust.js"], { "/api/permissions": function (u, init) {
      return init && init.method === "POST" ? post : get; } });
    w.__run("window.__tp = 1");
    await open(w);
    let b = card(w, "trust").querySelector("[data-pclear]");
    T.check("trust: the override has its clear button", !!b);
    if (b) {
      await key(w, b);
      const n = card(w, "trust").querySelector(".tp-note");
      T.check("trust: the keyboard is back on that Clear", active(w) === card(w, "trust").querySelector("[data-pclear]"), active(w).tagName);
      T.check("trust: a refused clear says so, with the server's reason", !!n && n.getAttribute("role") === "alert" &&
        /^Not cleared: The policy file is read only\.$/.test(txt(n)), txt(n));
      post = DOWN;
      await press(w, card(w, "trust").querySelector("[data-pclear]"));
      T.check("trust: no answer is said plainly", /^Not cleared: the dashboard did not answer$/.test(txt(card(w, "trust").querySelector(".tp-note"))),
        txt(card(w, "trust").querySelector(".tp-note")));
    }
    get = Object.assign({}, base, { trusted: false });
    post = { ok: false, error: "Could not sign the policy." };
    await open(w);
    T.check("trust: opening the card again clears the old message", !card(w, "trust").querySelector(".tp-note"));
    await key(w, card(w, "trust").querySelector("#tp-retrust"));
    T.check("trust: ...and back on Review & re-trust", active(w) === card(w, "trust").querySelector("#tp-retrust"), active(w).tagName);
    const n2 = card(w, "trust").querySelector(".tp-banner .tp-note");
    T.check("trust: a refused re-trust is said in the banner", /^Not re-trusted: Could not sign the policy\.$/.test(txt(n2)), txt(n2));
    // two overrides: the first Clear works, and the second must not inherit the focus
    get = Object.assign({}, base, { patterns: { "delete in root path": "auto", "kill a process": "never" } });
    post = { ok: true };
    await open(w);
    b = card(w, "trust").querySelector("[data-pclear]"); b.focus();
    w.__click(b);
    get = Object.assign({}, base, { patterns: { "kill a process": "never" } });
    await w.__tick(14);
    T.check("trust: after a Clear the focus is on the heading, not on the next rule's Clear", !!card(w, "trust").querySelector("[data-pclear]") &&
      active(w) === card(w, "trust").querySelector("h2"), active(w).tagName);
  });

  await scenario("shortcuts: what came of an answered request", async function () {
    let pending = [{ ticket: "t1", name: "Log Water" }], run = { ok: false, error: "The shortcut is missing." };
    const w = page(["aux_shortcuts.js"], {
      "/api/shortcuts": function () { return { ok: true, available: true, exposed_count: 0, pending: pending, recent: [], shortcuts: [] }; },
      "/api/shortcuts/run": function () { if (!run.__reject) pending = []; return run; } });
    await open(w);
    const btn = (v) => card(w, "shortcuts").querySelector('.sb-pend [data-' + v + '], .sb-pend .sb-' + v) ||
      Array.from(card(w, "shortcuts").querySelectorAll(".sb-pend button"))[v === "ok" ? 0 : 1];
    const line = () => card(w, "shortcuts").querySelector(".sb-answer");
    T.check("shortcuts: the status line is there, empty and polite", line() && line().getAttribute("role") === "status" && txt(line()) === "");
    run = DOWN;
    await key(w, btn("ok"));
    T.check("shortcuts: ...and the button that was pressed has the focus again", active(w) === btn("ok"), active(w).tagName);
    T.check("shortcuts: an answer that got no reply is not called delivered", /may not have been delivered/.test(txt(line())), txt(line()));
    T.check("...and can be given again", Array.from(card(w, "shortcuts").querySelectorAll(".sb-pend button")).every((b) => !b.disabled));
    run = { ok: false, error: "The shortcut is missing." };
    await key(w, btn("ok"));
    T.check("shortcuts: with the row gone the focus is on the heading", active(w) === card(w, "shortcuts").querySelector("h2"), active(w).tagName);
    T.check("shortcuts: a failed run is said after its row is gone", !card(w, "shortcuts").querySelector(".sb-pend") &&
      /Log Water.*The shortcut is missing\./.test(txt(line())) && line().classList.contains("err"), txt(line()));
    // the owner is on one request's Approve when another one replaces it
    pending = [{ ticket: "t2", name: "Log Water" }];
    await open(w);
    btn("ok").focus();
    pending = [{ ticket: "t3", name: "Erase Disk" }];
    await open(w);
    T.check("shortcuts: the focus never lands on another request's Approve", !!btn("ok") && active(w) !== btn("ok") &&
      active(w) === card(w, "shortcuts").querySelector("h2"), active(w).className || active(w).tagName);
  });

  for (const [key, file, route, what, good] of [
    ["appleapps", "aux_appleapps.js", "/api/apple_apps", "the Apple apps settings", null],
    ["trace", "aux_trace.js", "/api/trace/summary", "the trace summary", null],
    ["google", "aux_google.js", "/api/google/status", "the Google connection", { ok: true, configured: false, connected: false }]
  ]) {
    await scenario(key + ": failed read", async function () {
      for (const bad of [FAIL, DOWN]) {
        const w = page([file], { [route]: bad });
        await open(w);
        const c = card(w, key);
        const how = bad === FAIL ? "HTTP 500" : "no answer";
        const rt = Array.from(c.querySelectorAll("button")).filter((b) => txt(b) === "Retry")[0];
        T.check(key + " (" + how + "): says it could not load, with Retry", txt(c).indexOf("Could not load " + what) >= 0 && !!rt, txt(c).slice(0, 160));
        T.check(key + " (" + how + "): no raw exception", txt(c).indexOf("ValueError") < 0);
        const n = w.__fetches.length;
        if (rt) await press(w, rt);
        T.check(key + " (" + how + "): Retry asks again", w.__fetches.length > n);
        const n2 = w.__fetches.length;
        await open(w);
        T.check(key + " (" + how + "): so does opening Settings again", w.__fetches.length > n2);
        if (good) {
          w.__routes[route] = good; await open(w);
          T.check(key + " (" + how + "): and a good answer replaces the failure", txt(card(w, key)).indexOf("Could not load") < 0);
        }
      }
    });
  }

  await scenario("update card", async function () {
    const w = page(["aux_update.js"], {});
    const U = w.hermesUpdate, d = w.document;
    const draw = function (st) { const x = d.createElement("div"); x.innerHTML = U.cardHTML(st); return x; };
    const ver = { ok: true, version: "1.4.0", checkout: "git", channel: "stable" };
    let x = draw({ ver: ver, check: { error: "network unreachable", latest: null, update_available: false } });
    T.check("update: a failed check says only that", /Could not check for updates: network unreachable/.test(txt(x)) &&
      !/No newer release|Up to date/.test(txt(x)));
    T.check("update: before a check has finished it says so", /Not checked yet/.test(txt(draw({ ver: ver, check: null }))));
    x = draw({ ver: ver, check: { error: "rate limited", stale: true, latest: "v1.4.0", update_available: false, checked_at: 1700000000 } });
    T.check("update: an older good answer is still marked as older", /showing the last successful check/.test(txt(x)));
    x = draw({ ver: {}, check: {} });
    const sel = x.querySelector("#upd-channel");
    T.check("update: an unread version is not v?, a git checkout or Stable", !/v\?|git checkout/.test(txt(x.querySelector(".upd-head"))) &&
      sel.disabled && !x.querySelector('option[value="stable"]').hasAttribute("selected"));
    T.check("update: the heading's name is its title", txt(x.querySelector("#" + x.querySelector("h2").getAttribute("aria-labelledby"))) === "Software update");

    w.__routes = { "/api/version": ver, "/api/update/check": { ok: true, latest: "v1.5.0", update_available: true, checked_at: 1700000000 },
      "/api/update/status": { running: false }, "/api/update/channel": { __status: 400, body: { ok: false, error: "That channel is not available." } } };
    await U.check(true); await w.__tick(10);
    const tab = d.getElementById("tab-mind");
    T.check("update: the Settings row says what its dot means", tab.getAttribute("aria-label") === "Settings — an update is available" &&
      tab.getAttribute("title") === "Settings — an update is available" && tab.querySelectorAll(".upd-dot").length === 1);
    await U.check(true); await w.__tick(10);
    T.check("update: ...once, however often it is found", tab.querySelectorAll(".upd-dot").length === 1 && txt(tab) === "Settings");
    const cs = card(w, "update").querySelector("#upd-channel");
    cs.value = "main"; cs.onchange(); await w.__tick(10);
    const row = card(w, "update").querySelector("#upd-channel").closest(".upd-row");
    const after = row.nextElementSibling;
    T.check("update: a refused channel is explained directly under it", after && after.getAttribute("role") === "alert" &&
      txt(after) === "That channel is not available.", txt(after));
    w.__routes["/api/update/channel"] = FAIL;
    const cs2 = card(w, "update").querySelector("#upd-channel");
    cs2.focus(); cs2.value = "main"; cs2.onchange(); await w.__tick(10);
    T.check("update: an exception's name is not a reason", !/ValueError/.test(txt(card(w, "update"))) &&
      /Not changed: the dashboard hit an error/.test(txt(card(w, "update"))));
    T.check("update: the keyboard is still on the channel", active(w) === card(w, "update").querySelector("#upd-channel"), active(w).tagName);
    w.__routes["/api/update/check"] = { ok: true, latest: "v1.4.0", update_available: false, checked_at: 1700000000 };
    await U.check(true); await w.__tick(10);
    T.check("update: and it is Settings again when there is none", !tab.hasAttribute("aria-label") &&
      tab.getAttribute("title") === "Settings" && !tab.querySelector(".upd-dot"));
  });

  await scenario("health card", async function () {
    const w = page(["aux_doctor.js"], { "/api/doctor": FAIL });
    await open(w);
    let c = card(w, "doctor");
    T.check("health: a run that never came back has no counts or verdict", !c.querySelector(".docsum") && !/Not run yet/.test(txt(c)) &&
      /Could not load the health checks/.test(txt(c)));
    w.__routes["/api/doctor"] = { ok: true, generated: 1700000000, summary: { pass: 1, warn: 0, fail: 0 }, checks: [{ id: "a", label: "A", status: "pass", detail: "" }] };
    await open(w);
    T.check("health: opening Settings again retries", /Everything checks out/.test(txt(card(w, "doctor"))));
    w.navigator.clipboard = { writeText: function () { return Promise.reject(new Error("NotAllowedError")); } };
    await w.hermesDoctor.copyReport(); await w.__tick(6);
    T.check("health: a refused clipboard is not reported as copied", w.__toasts.length === 0 &&
      /Could not reach the clipboard/.test(w.hermesDoctor.state.err), w.__toasts);
    w.hermesDoctor.state.err = "";
    w.__routes["/api/doctor?format=text"] = { __status: 500, body: "doctor could not run — ImportError: cannot load doctor.py" };
    w.__routes["/api/doctor"] = w.__routes["/api/doctor?format=text"];
    await w.hermesDoctor.copyReport(); await w.__tick(6);
    T.check("health: a failed report says what failed, not the exception", /^The report failed \(HTTP 500\)/.test(w.hermesDoctor.state.err) &&
      !/ImportError/.test(w.hermesDoctor.state.err), w.hermesDoctor.state.err);
  });

  await scenario("config card", async function () {
    let dry = { ok: true, plan: { layout: { changed: true, adds: ["rss"] }, models: { active: { from: "a/b", to: "a/c", downloaded: true } } } };
    const w = page(["aux_config.js"], { "/api/config/snapshot": { ok: true, file: { exists: true, path: "/Users/me/s.json", bytes: 10 }, drift: {} },
      "/api/config/import": function () { return dry; } });
    await open(w);
    const c = card(w, "config"), q = (s) => c.querySelector(s);
    const heads = Array.from(c.querySelectorAll(".cf-band")).map(txt);
    T.check("config: Export and Restore are two labelled groups", heads.join("|") === "Export|Restore", heads);
    const order = Array.from(c.querySelectorAll(".cf-band,#cf-export,#cf-preview,#cf-plan,#cf-apply")).map((n) => n.id || txt(n));
    T.check("config: each action sits under its own heading", order.join(" ") === "Export cf-export Restore cf-preview cf-plan cf-apply", order);
    await press(w, q("#cf-preview"));
    T.check("config: a plan brings its commit", q("#cf-apply").style.display !== "none" && q("#cf-chk-wrap").style.display !== "none");
    q("#cf-active").checked = true;
    dry = FAIL;
    await press(w, q("#cf-preview"));
    T.check("config: a preview that failed leaves nothing to apply", txt(q("#cf-plan")) === "" && q("#cf-apply").style.display === "none" &&
      q("#cf-chk-wrap").style.display === "none" && q("#cf-active").checked === false);
    T.check("config: the reason is announced, without the exception's name", q("#cf-rmsg").getAttribute("role") === "alert" &&
      /^Could not preview the restore/.test(txt(q("#cf-rmsg"))) && !/ValueError/.test(txt(q("#cf-rmsg"))), txt(q("#cf-rmsg")));
    T.check("config: previews only", posts(w, "/api/config/import").every((f) => JSON.parse(f.init.body).dry_run === true));
    w.__routes["/api/config/export"] = { ok: true, path: "docs/state-snapshot.json", bytes: 2048 };
    await key(w, q("#cf-export"));
    T.check("config: what an Export wrote is still said after the card's refresh", /Wrote docs\/state-snapshot\.json/.test(txt(q("#cf-exmsg"))) &&
      txt(q("#cf-copy")) === "Copy path", txt(q("#cf-exmsg")));
    T.check("config: ...with the keyboard back on Export", active(w) === q("#cf-export"), active(w).tagName);
  });

  await scenario("dates carry their day, and their year", async function () {
    const now = new Date(), M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const at = (y, mo, d) => new Date(y, mo, d, 16, 10).getTime() / 1000;
    const old = at(2023, 10, 14);
    const w = page(["aux_update.js", "aux_doctor.js", "aux_shortcuts.js", "aux_trust.js"], {
      "/api/shortcuts": { ok: true, available: true, pending: [], shortcuts: [{ id: "a", name: "A", last_run: { ts: old, status: "done" } }],
        recent: [{ ts: now.getTime() / 1000, status: "done", name: "A" }] },
      "/api/permissions": { ok: true, trusted: true, classes: [], recent: [{ ts: old, action: "asked" }] } });
    T.check("update: another year is named", w.hermesUpdate.fmtWhen(old) === "Nov 14, 2023, 4:10 PM", w.hermesUpdate.fmtWhen(old));
    await open(w);
    T.check("shortcuts: a last run is dated", /Last: Nov 14, 2023, 4:10 PM/.test(txt(card(w, "shortcuts").querySelector(".sb-last"))));
    T.check("shortcuts: today is its time alone", /^\d+:\d\d [AP]M$/.test(txt(card(w, "shortcuts").querySelector(".sb-dtime"))));
    T.check("trust: a past decision is dated", txt(card(w, "trust").querySelector(".tp-dtime")) === "Nov 14, 2023, 4:10 PM");
    const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 9, 5);
    T.check("update: this year's is not", w.hermesUpdate.fmtWhen(y.getTime() / 1000) === M[y.getMonth()] + " " + y.getDate() +
      (y.getFullYear() !== now.getFullYear() ? ", " + y.getFullYear() : "") + ", 9:05 AM");
  });

  await scenario("code graph card", async function () {
    const w = page(["aux_graphify.js"], { "/api/graph/stats": FAIL });
    await open(w);
    T.check("graph: a failed read is not 'no graph yet'", /Could not load the code graph/.test(txt(card(w, "graphify"))) &&
      !/No graph yet/.test(txt(card(w, "graphify"))));
    w.__routes["/api/graph/stats"] = { ok: false, available: false };
    await press(w, card(w, "graphify").querySelector("[data-gfy-retry]"));
    T.check("graph: Retry reads again, and an absent graph says how to build one", /No graph yet/.test(txt(card(w, "graphify"))));
  });

  T.done();
})().catch((e) => { console.log("  FAIL threw " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
