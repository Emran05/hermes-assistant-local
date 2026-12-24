// Settings > Connections (GitHub, Google, Apple apps, Data & Network), the
// settings fix round of 2026-12-21.
//
//   GitHub   Remove says so and asks first, on every row; Update key opens the
//            connect form in the card with the connected repositories listed and
//            the token kept nowhere; a moved repository says why and what to do;
//            an answer stands beside the control that was pressed; the Pause word
//            is the switch's own; a new key's result is brought on screen, but
//            an answer never takes the page or the keyboard from an owner who has
//            gone on to something else; the open form's list follows Remove and
//            Enable, and names what the new key would turn on; the second click of
//            a double-click ends nothing
//   Google   a paste that is not JSON stays in its box; Copy link stands in step 3
//   all      "not available" is never the reason given for a failed change
//
// The REAL aux files run on the mini DOM (_a11y_dom.js) against fake /api
// answers. No dashboard, no model, no network, no GitHub.
"use strict";
const fs = require("fs");
const path = require("path");
const { createWindow, harness, Event } = require("./_a11y_dom.js");
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const T = harness("settings: connections");
// index.html's own esc(), so the cards escape as they do on the page
const ESC = (fs.readFileSync(path.join(REPO, "dashboard", "index.html"), "utf8").match(/^function esc\(s\)\{.*\}$/m) || [""])[0];
const read = (f) => fs.readFileSync(path.join(REPO, "dashboard", f), "utf8");
const NOW = Math.floor(Date.now() / 1000);
// what server.py sends for an exception outside /api/github/, and what the
// GitHub routes send for one
const HIT = { __status: 500, body: { ok: false, error: "not available", detail: "OSError: [Errno 28] No space left on device" } };
const HIT_GH = { __status: 500, body: { ok: false, error: "internal: OSError" } };
const TOKEN = "github_pat_11FAKEFAKE0000_thisIsATestTokenNotARealOne0123456789zz";

const HTML = "<!doctype html><html><head></head><body><button id=\"out\">outside</button><textarea id=\"other\"></textarea>" +
  '<div id="view-mind"><section id="sec-connections"><div class="set-body"><div data-legacy-slot></div></div></section><section id="sec-github"><div class="set-body"></div></section></div>' +
  '<div id="toast" role="status"></div></body></html>';

// every focus() and scrollIntoView() the page makes, in order (the mini DOM
// itself neither scrolls nor honours the options), and every caret it puts back
const FOCUS = [], SCROLL = [], CARET = [];
(function () {
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const patch = (k, fn) => {
    let p = Object.getPrototypeOf(createWindow({ html: HTML }).document.body);
    while (p && !has(p, k)) p = Object.getPrototypeOf(p);
    p[k] = fn(p[k]);
  };
  patch("focus", (real) => function (o) { FOCUS.push({ el: this, still: !!(o && o.preventScroll === true) }); return real.call(this, o); });
  patch("scrollIntoView", () => function (o) { SCROLL.push({ el: this, block: o && o.block }); });
  patch("setSelectionRange", () => function (a, b) { CARET.push({ el: this, at: [a, b] }); });
})();

function page(files, routes) {
  const w = createWindow({ html: HTML });
  w.__routes = Object.assign({}, routes);
  w.__defaultRoute = { __status: 404, body: { ok: false, error: "no route" } };
  w.__asked = []; w.__say = true;
  w.confirm = function (m) { w.__asked.push(String(m)); return w.__say; };
  w.__toasts = [];
  w.toast = function (m) { w.__toasts.push(m); };
  w.__logs = [];
  w.console = { log: (m) => w.__logs.push(m), warn: (m) => w.__logs.push(m), error: (m) => w.__logs.push(m), info() {}, debug() {} };
  w.open = function () { return {}; };
  w.__run(ESC, "esc.js");
  for (const f of files) w.__run(read(f), f);
  return w;
}
const card = (w, id) => w.document.getElementById("mind-extra-" + (id || "github"));
const txt = (n) => (n ? String(n.textContent || "").replace(/\s+/g, " ").trim() : "");
const open = async (w) => { await w.mindExtras(); await w.__tick(14); };
const press = async (w, el, init) => { w.__click(el, init); await w.__tick(16); };
const bodies = (w, p) => w.__fetches.filter((f) => f.url.split("?")[0] === p && f.init && f.init.method === "POST")
  .map((f) => JSON.parse(f.init.body || "{}"));
const post = (answer, get) => function (u, init) { return init && init.method === "POST" ? answer() : get; };
async function scenario(name, fn) {
  try { await fn(); } catch (e) {
    T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | "));
  }
}

// ---- GitHub fixtures ------------------------------------------------------
function row(name, extra) {
  return Object.assign({ full_name: name, private: true, default_branch: "main", enabled: true, listed: true, writable: true,
    protection: { state: "protected", text: "main protected" }, writes_ok: true, writes_blocked: null, enable_blocked: null,
    removed: false, moved: false, moved_reason: null, check_error: null, prepared: false,
    sandbox: "/Users/me/HermesSandbox/github/" + name, last_check: NOW - 60 }, extra || {});
}
const MOVED = "octo/old was renamed or transferred on GitHub (it is now octo/new): remove it and add it under its new name. " +
  "Hermes will not write to it until then.";
const rows = () => [row("octo/site", { prepared: true }), row("octo/lib"),
  row("octo/off", { enabled: false, writes_ok: false, writes_blocked: "octo/off is not enabled for Hermes." }),
  row("octo/old", { enabled: false, moved: true, moved_reason: MOVED, writes_ok: false,
    check_error: "renamed or transferred on GitHub (status 301)" }),
  row("octo/kept", { enabled: false, removed: true, prepared: true, writes_ok: false, writes_blocked: "octo/kept is not connected to Hermes." })];
function gh(extra) {
  return Object.assign({ ok: true, connected: true, kind: "fine_grained_pat", login: "octo", user_id: 4,
    expires_at: NOW + 20 * 86400, expires_in_days: 20, no_expiry: false, writes_paused: false,
    paused: { by_owner_switch: false, switch: null, holds: [] }, repos: rows(), enabled: ["octo/site", "octo/lib"], pending: 0,
    drift: [{ repo: "octo/site", branch: "hermes/odd", sha: "a".repeat(40), kind: "unknown", seen_at: NOW - 60, acked: false }],
    attention: [{ id: "drift:octo/site:hermes/odd", level: "bad", since: NOW - 60, repo: "octo/site",
      text: "Something other than Hermes pushed to hermes/odd on octo/site." }],
    ambient: null, push_budget: { limit: 10, used: 0, left: 10 }, check: { last: NOW - 60, ok: true, error: null, next: NOW + 9000 },
    ruleset: {}, headline: "" }, extra || {});
}
const ghPage = async (st, routes) => {
  const w = page(["aux_github.js"], Object.assign({ "/api/github/status": st || gh(),
    "/api/github/ambient": { ok: true, ambient: { items: [] } }, "/api/access": { dirs: [] },
    "/api/github/changes": { ok: true, pending: 0, changes: [] },
    "/api/github/create_url": { ok: true, url: "https://github.com/settings/personal-access-tokens/new?name=Hermes", target_name: "octo" }
  }, routes || {}));
  await w.__tick(8);
  await open(w);
  return w;
};
const btn = (w, a, repo) => Array.from(card(w).querySelectorAll('button[data-gh="' + a + '"]'))
  .filter((b) => !repo || b.getAttribute("data-repo") === repo)[0] || null;
const rowOf = (w, repo) => Array.from(card(w).querySelectorAll(".gh-row"))
  .filter((r) => txt(r.querySelector(".gh-row-l")).indexOf(repo) === 0)[0] || null;
// the rest of a row, or of a line, is behind its chevron: opened as the owner does
const unfold = async (w, key) => {
  const b = Array.from(card(w).querySelectorAll('button[data-gh="more"]')).filter((x) => x.getAttribute("data-fold") === key)[0];
  if (b.getAttribute("aria-expanded") !== "true") await press(w, b);
};
const notes = (w) => Array.from(card(w).querySelectorAll("[data-gh-notice]"));

(async function main() {
  // ---- world-1: Remove ----------------------------------------------------
  await scenario("github: Remove", async function () {
    const st = gh(), after = gh({ repos: rows().filter((r) => r.full_name !== "octo/lib"), sandboxes_kept: [], mirrors_left: [] });
    let answer = after;
    const w = await ghPage(st, { "/api/github/repos": () => answer });
    T.check("github: no button says Disable", !Array.from(card(w).querySelectorAll("button")).some((b) => /Disable/.test(txt(b))));
    T.check("github: every connected row says Remove, a row that is not enabled too",
      ["octo/site", "octo/lib", "octo/off", "octo/old"].every((r) => btn(w, "repo-off", r) && txt(btn(w, "repo-off", r)) === "Remove"));
    T.check("github: a removed row is tagged and only offers Enable", /Removed/.test(txt(rowOf(w, "octo/kept"))) &&
      !btn(w, "repo-off", "octo/kept") && !!btn(w, "repo-on", "octo/kept"));
    w.__say = false;
    await press(w, btn(w, "repo-off", "octo/lib"));
    const q = w.__asked[0] || "";
    T.check("github: Remove asks first, naming the repository", w.__asked.length === 1 && /^Remove octo\/lib from Hermes\?/.test(q), q);
    T.check("github: ...what is cancelled, what is deleted, what stays, and the way back",
      /waiting for your review is cancelled/.test(q) && /deletes its own copy/.test(q) && /sandbox folder stays/.test(q) &&
      / To bring the repository back later you need a new token: list it again under Update key\.$/.test(q), q);
    T.check("github: No sends nothing", bodies(w, "/api/github/repos").length === 0 && !!rowOf(w, "octo/lib"));
    w.__say = true;
    await unfold(w, "repo:octo/lib");
    btn(w, "repo-off", "octo/lib").focus();
    await press(w, btn(w, "repo-off", "octo/lib"));
    T.check("github: Yes sends the same request as before", JSON.stringify(bodies(w, "/api/github/repos")) === '[{"op":"remove","repo":"octo/lib"}]',
      bodies(w, "/api/github/repos"));
    const n = notes(w)[0];
    T.check("github: with its row gone, the list says what happened", !rowOf(w, "octo/lib") && notes(w).length === 1 &&
      /^octo\/lib was removed from Hermes\.$/.test(txt(n)) && n.getAttribute("role") === "status", txt(n));
    T.check("github: ...under the Repositories heading, where the keyboard is too", /Repositories/.test(txt(w.document.activeElement)) &&
      n.previousElementSibling && n.previousElementSibling.contains(w.document.activeElement), txt(w.document.activeElement));
    // the second click of a double-click lands on whatever row moved up
    const before = w.__asked.length;
    await press(w, btn(w, "repo-off", "octo/site"), { detail: 2 });
    T.check("github: the second click of a double-click removes nothing", w.__asked.length === before && bodies(w, "/api/github/repos").length === 1);
    answer = gh({ sandboxes_kept: ["/Users/me/HermesSandbox/github/octo/site"], mirrors_left: ["octo__site.git"] });
    await press(w, btn(w, "repo-off", "octo/site"));
    T.check("github: a kept sandbox and a copy left behind are both said", /Its sandbox folder stays: \/Users\/me/.test(txt(notes(w)[0])) &&
      /could not delete its own copy: octo__site\.git/.test(txt(notes(w)[0])), txt(notes(w)[0]));
    // the server keeps a prepared repository's row (E07): the same key enables it again
    const kept = w.__asked[w.__asked.length - 1];
    T.check("github: a prepared one comes back with its own Enable, and the question says that", /^Remove octo\/site from Hermes\?/.test(kept) &&
      / To bring the repository back later, press Enable in its row\.$/.test(kept) && !/new token/.test(kept), kept);
  });

  // ---- the second click of a double-click: "That was me" goes, Account moves up
  await scenario("github: a double-click", async function () {
    const all = {};
    ["repos", "disconnect", "revoke", "drift/ack"].forEach((p) => { all["/api/github/" + p] = gh(); });
    const w = await ghPage(null, all);
    const sent = () => w.__fetches.filter((f) => f.init && f.init.method === "POST").length;
    for (const a of ["revoke", "disconnect", "repo-on", "repo-off", "drift-ack"]) {
      await press(w, btn(w, a), { detail: 2 });
      T.check("github: the second click of a double-click does not press " + a, w.__asked.length === 0 && sent() === 0, w.__asked);
    }
    w.__say = false;
    await press(w, btn(w, "revoke"), { detail: 1 });
    T.check("github: ...a first click does", w.__asked.length === 1 && /^Revoke this key on GitHub now\?/.test(w.__asked[0]), w.__asked);
  });

  // ---- world-4: a moved repository ----------------------------------------
  await scenario("github: moved", async function () {
    const w = await ghPage();
    const r = rowOf(w, "octo/old");
    T.check("github: a moved repository says why and what to do", txt(r).indexOf(MOVED) >= 0, txt(r));
    T.check("github: ...offers Remove, not an Enable that cannot work", !!btn(w, "repo-off", "octo/old") && !btn(w, "repo-on", "octo/old"));
  });

  // ---- world-2 and ruling 4: the answer stands beside the control ----------
  await scenario("github: where the answer appears", async function () {
    const all = {};
    ["repos", "pause", "check", "disconnect", "revoke", "drift/ack"].forEach((p) => { all["/api/github/" + p] = HIT_GH; });
    const w = await ghPage(null, all);
    const place = async (el, words, host, what) => {
      SCROLL.length = 0;
      await press(w, el());
      const n = notes(w)[0], h = host();
      T.check("github: " + what + " says it did not happen, and why, in the owner's words", notes(w).length === 1 && txt(n) === words &&
        n.getAttribute("role") === "alert", txt(n));
      T.check("github: " + what + ": the answer is beside the control and brought on screen", !!n && !!h && h.contains(n) &&
        SCROLL.some((s) => s.el === n && s.block === "nearest"));
    };
    const inRow = (a, r) => () => { const b = btn(w, a, r); return b && b.closest(".gh-row"); };
    await place(() => btn(w, "repo-on", "octo/off"), "Not enabled: the dashboard hit an error.", inRow("repo-on", "octo/off"), "Enable");
    await place(() => btn(w, "repo-off", "octo/lib"), "Not removed: the dashboard hit an error.", inRow("repo-off", "octo/lib"), "Remove");
    await place(() => btn(w, "drift-ack"), "Not changed: the dashboard hit an error.", () => btn(w, "drift-ack").closest(".gh-att"), "That was me");
    const sw = card(w).querySelector('input[data-gh="pause"]');
    sw.checked = true;
    sw.dispatchEvent(new Event("change", { bubbles: true }));
    await w.__tick(16);
    const psw = card(w).querySelector('input[data-gh="pause"]');
    T.check("github: a refused Pause is said right under its own line, the switch back where it was", notes(w).length === 1 &&
      psw.closest(".set-one").nextElementSibling.contains(notes(w)[0]) && txt(notes(w)[0]) === "Not changed: the dashboard hit an error." && !psw.checked, txt(notes(w)[0]));
    for (const [a, words, row] of [["check-now", "Not checked", "gh-account"], ["disconnect", "Not disconnected", "gh-key"], ["revoke", "The key may not be revoked", "gh-key"]]) {
      await press(w, btn(w, a));
      const n = notes(w)[0], l = card(w).querySelector('[data-row="' + row + '"]');
      T.check("github: " + a + ": the answer is right under the line it belongs to, and not in a fold", notes(w).length === 1 &&
        l.nextElementSibling.contains(n) && !n.closest(".set-fold") && txt(n) === words + ": the dashboard hit an error.", txt(n));
    }
    w.__routes["/api/github/repos"] = { __status: 409, body: { ok: false, error: "busy", hint: "Hermes is already checking with GitHub. Try again in a moment." } };
    await press(w, btn(w, "repo-on", "octo/off"));
    T.check("github: the server's own words are kept", txt(notes(w)[0]) === "Hermes is already checking with GitHub. Try again in a moment.", txt(notes(w)[0]));
    w.__routes["/api/github/repos"] = { __reject: "offline" };
    await press(w, btn(w, "repo-on", "octo/off"));
    T.check("github: no answer is said as that", txt(notes(w)[0]) === "Not enabled: the dashboard did not answer.", txt(notes(w)[0]));
    const py = read("aux_github.py");
    T.check("github: the server's busy answers carry that sentence", (py.match(/return _GH_BUSY_409/g) || []).length === 3 &&
      /_GH_BUSY_409 = \(\{"ok": False, "error": "busy",\s+"hint": "Hermes is already checking with GitHub\. Try again in a moment\."\}, 409\)/.test(py));
  });

  // ---- a refused Enable gives the reason once ------------------------------
  await scenario("github: a refused Enable", async function () {
    const WHY = "Pushing a hermes/ branch runs .github/workflows/deploy.yml, which reads the secrets DEPLOY_KEY.";
    const add = (row_, why) => gh({ repos: rows().map((r) => r.full_name === "octo/off" ? row("octo/off", { enabled: false, enable_blocked: row_ }) : r),
      added: { full_name: "octo/off", enabled: false, enable_blocked: why } });
    let answer = add(WHY, WHY);
    const w = await ghPage(null, { "/api/github/repos": () => answer });
    await press(w, btn(w, "repo-on", "octo/off"));
    const r = rowOf(w, "octo/off");
    T.check("github: the row gives the reason, the answer only says it was not enabled", txt(notes(w)[0]) === "octo/off could not be enabled." &&
      notes(w)[0].getAttribute("role") === "alert" && r.contains(notes(w)[0]) && txt(r).split(WHY).length === 2, txt(r));
    answer = add(null, WHY);
    await press(w, btn(w, "repo-on", "octo/off"));
    T.check("github: a reason the row does not show is in the answer", txt(notes(w)[0]) === "octo/off could not be enabled: " + WHY, txt(notes(w)[0]));
    answer = add(null, null);
    await press(w, btn(w, "repo-on", "octo/off"));
    T.check("github: with no reason at all, GitHub refused it", txt(notes(w)[0]) === "octo/off could not be enabled: GitHub refused it.", txt(notes(w)[0]));
  });

  // ---- an answer that comes after the owner went on to something else ------
  await scenario("github: a late answer", async function () {
    let done, gate;
    const wait = () => { gate = new Promise((r) => { done = r; }); };
    wait();
    const w = await ghPage(null, { "/api/github/connect": () => gate, "/api/github/repos": () => gate });
    const other = w.document.getElementById("other"), quiet = () => SCROLL.length === 0 && FOCUS.length === 0 && w.document.activeElement === other;
    const go = async (el, answer) => {               // press, go to the other card, then the answer
      await press(w, el());
      other.focus();
      SCROLL.length = FOCUS.length = 0;
      done(answer);
      await w.__tick(16);
      wait();
    };
    await go(() => btn(w, "repo-on", "octo/off"), gh({ added: { full_name: "octo/off", enabled: false, enable_blocked: null } }));
    T.check("github: a late Enable neither scrolls nor takes the keyboard", notes(w).length === 1 && quiet(), [SCROLL.length, FOCUS.length]);
    await press(w, btn(w, "update-key"));
    const sendKey = () => { card(w).querySelector("input[data-gh-token]").value = TOKEN; return btn(w, "check"); };
    await go(sendKey, { __status: 422, body: { ok: false, refused: true, stored: false, lines: ["It can read Actions secrets."], final: "Nothing was stored." } });
    T.check("github: a late refusal of the key neither", !!card(w).querySelector(".ghc-panel.ref") && quiet(), [SCROLL.length, FOCUS.length]);
    await go(sendKey, gh({ stored: true, checks_passed: {}, warnings: [] }));
    T.check("github: a late accepted key neither", /Connected as/.test(txt(card(w).querySelector(".ghc-panel"))) && quiet(), [SCROLL.length, FOCUS.length]);

    // typing in this card's own list while a row's answer comes
    await press(w, btn(w, "dismiss"));
    await press(w, btn(w, "update-key"));
    const list = () => card(w).querySelector("textarea[data-gh-repos]");
    await press(w, btn(w, "repo-on", "octo/off"));
    list().focus();
    list().value = "octo/xx\n" + list().value;
    for (const [k, v] of [["selectionStart", 6], ["selectionEnd", 7]]) Object.defineProperty(list(), k, { value: v });
    SCROLL.length = CARET.length = 0;
    const typed = list().value, was = list();
    done(gh({ added: { full_name: "octo/off", enabled: false, enable_blocked: null } }));
    await w.__tick(16);
    T.check("github: a row's answer leaves the owner typing in the list where they were", list() !== was && w.document.activeElement === list() &&
      list().value === typed && SCROLL.length === 0, [SCROLL.length, list().value]);
    T.check("github: ...with the caret where it was, not at the end", CARET.length > 0 && CARET[CARET.length - 1].el === list() &&
      CARET[CARET.length - 1].at.join() === "6,7", CARET.map((c) => c.at));
  });

  // ---- world-5: the Pause word --------------------------------------------
  await scenario("github: held", async function () {
    const hold = { id: "permission", text: "Your GitHub key can now change settings.", since: NOW - 60 };
    const w = await ghPage(gh({ writes_paused: true, paused: { by_owner_switch: false, switch: null, holds: [hold] } }));
    const sw = card(w).querySelector('input[data-gh="pause"]'), r = sw.closest(".set-one");
    T.check("github: a hold does not call an off switch Paused", !sw.checked && txt(sw.parentNode) === "Off", txt(sw.parentNode));
    T.check("github: ...the row is tagged Held and still says why", txt(r.querySelector(".set-row-label")) === "Pause GitHub writes" && txt(r.querySelector(".gh-tl .gh-chip")) === "Held" &&
      txt(r).indexOf("Writes are held until this is fixed: " + hold.text) >= 0, txt(r));
    w.__routes["/api/github/pause"] = { __status: 409, body: { ok: false, error: "held", holds: [hold], hint: "GitHub writes stay paused until this is fixed." } };
    sw.checked = true;
    sw.dispatchEvent(new Event("change", { bubbles: true }));
    await w.__tick(16);
    T.check("github: turned down because of the hold, it says so once, as a refusal", notes(w).length === 1 &&
      notes(w)[0].getAttribute("role") === "alert" && txt(notes(w)[0]) === "GitHub writes stay paused until this is fixed.", txt(notes(w)[0]));
    const w2 = await ghPage(gh({ writes_paused: true, paused: { by_owner_switch: true, switch: { by: "dashboard", at: NOW }, holds: [] } }));
    const s2 = card(w2).querySelector('input[data-gh="pause"]');
    T.check("github: the owner's own pause reads Paused, with no Held tag", s2.checked && txt(s2.parentNode) === "Paused" &&
      !/Held/.test(txt(s2.closest(".set-one"))), txt(s2.parentNode));
  });

  // ---- world-3, ruling 18: Update key -------------------------------------
  await scenario("github: Update key", async function () {
    const seen = [];
    let answer = { __status: 422, body: { ok: false, refused: true, stored: false,
      lines: ["It can read Actions secrets."], final: "Nothing was stored." } };
    const w = await ghPage(null, { "/api/github/connect": (u, init) => { seen.push(JSON.parse(init.body)); return answer; } });
    T.check("github: a connected card offers Update key, and no token field yet", !!btn(w, "update-key") &&
      txt(btn(w, "update-key")) === "Update key" && !card(w).querySelector("[data-gh-token]"));
    T.check("github: ...in the Key line, in plain sight, with Disconnect and Revoke behind that line's chevron", (() => {
      const l = card(w).querySelector('[data-row="gh-key"]'), f = card(w).querySelector("#gh-fold-key");
      return l.contains(btn(w, "update-key")) && f.hidden && f.contains(btn(w, "disconnect")) && f.contains(btn(w, "revoke")) &&
        l.querySelector(".set-chev").getAttribute("aria-controls") === "gh-fold-key";
    })());
    T.check("github: the server's warning names the button that is there", /Your GitHub key expires %s\.[\s"]+Create a new one with[\s"]+Update key in Settings › GitHub/.test(read("aux_github.py")));
    await press(w, btn(w, "update-key"));
    const ta = () => card(w).querySelector("textarea[data-gh-repos]"), tok = () => card(w).querySelector("input[data-gh-token]");
    T.check("github: it opens the connect form inside the card", !!ta() && !!tok() && !!btn(w, "check") && !!btn(w, "open") && !!btn(w, "disconnect"));
    T.check("github: the connected repositories are listed; not a removed one, not a moved name",
      ta().value === "octo/site\nocto/lib\nocto/off", ta().value);
    T.check("github: the form says what the list does", /turned on for Hermes/.test(txt(card(w))) && /leave out is removed/.test(txt(card(w))) &&
      /bring one back/.test(txt(card(w))));
    T.check("github: ...and that the key in use stays until a new one is accepted", /stays in use until the new one is accepted/.test(txt(card(w))));
    T.check("github: opening it asks and sends nothing", w.__asked.length === 0 && seen.length === 0);
    // a token pasted, then another button on the card redraws it
    tok().value = TOKEN;
    await press(w, btn(w, "ambient") || btn(w, "open"));
    T.check("github: a redraw keeps a token that is pasted and not sent", tok().value === TOKEN, tok().value);
    T.check("github: ...as the same field, never as markup or state", card(w).innerHTML.indexOf(TOKEN) < 0 &&
      JSON.stringify(w.hermesGitHub.state).indexOf(TOKEN) < 0);
    ta().value = "octo/site\nocto/back";
    ta().dispatchEvent(new Event("input", { bubbles: true }));
    SCROLL.length = 0;
    await press(w, btn(w, "check"));
    T.check("github: the token goes out once, with the list as edited", seen.length === 1 && seen[0].token === TOKEN &&
      JSON.stringify(seen[0].repos) === '["octo/site","octo/back"]', seen.map((s) => s.repos));
    const ref = card(w).querySelector(".ghc-panel.ref");
    T.check("github: a refused key says the key was not updated, and why", !!ref && ref.getAttribute("role") === "alert" &&
      /Key not updated/.test(txt(ref)) && !/Not connected/.test(txt(ref)) && /It can read Actions secrets\./.test(txt(ref)), txt(ref));
    T.check("github: ...brought on screen", SCROLL.some((s) => s.el === ref && s.block === "nearest"));
    T.check("github: ...with the field empty, the list kept and the account still connected", tok().value === "" &&
      ta().value === "octo/site\nocto/back" && !!btn(w, "disconnect"));
    // an empty list would leave everything on, the opposite of what the form says
    for (const none of ["", "  \n , "]) {
      ta().value = none;
      tok().value = TOKEN;
      await press(w, btn(w, "check"));
      T.check("github: an empty list sends nothing and says what to do", seen.length === 1 &&
        txt(card(w).querySelector(".gh-err")) === "List at least one repository. To take them all away from Hermes, use Disconnect.",
        txt(card(w).querySelector(".gh-err")));
    }
    T.check("github: the form says what else goes with a repository that is left out",
      /waiting for your review is cancelled, and Hermes deletes its own copy/.test(txt(card(w))));
    await press(w, btn(w, "update-cancel"));
    T.check("github: Cancel closes the form and gives the keyboard back", !tok() && w.document.activeElement === btn(w, "update-key"));

    // ---- world-11: the result of a new key ----
    await press(w, btn(w, "update-key"));
    answer = Object.assign(gh({ stored: true, checks_passed: { contents_write: "verified" }, warnings: [] }));
    tok().value = TOKEN;
    FOCUS.length = SCROLL.length = 0;
    await press(w, btn(w, "check"));
    const res = Array.from(card(w).querySelectorAll(".ghc-panel")).filter((p) => /Connected as/.test(txt(p)))[0];
    T.check("github: an accepted key closes the form and shows its result", !!res && !tok());
    const at = SCROLL.findIndex((s) => s.el === card(w) && s.block === "start");
    T.check("github: ...the card is scrolled to its start", at >= 0, SCROLL.map((s) => s.block));
    T.check("github: ...and the focus is on the result, without a second scroll", w.document.activeElement === res &&
      FOCUS.length > 0 && FOCUS[FOCUS.length - 1].el === res && FOCUS[FOCUS.length - 1].still);
    T.check("github: the token is nowhere", w.document.documentElement.outerHTML.indexOf(TOKEN) < 0 &&
      JSON.stringify(w.hermesGitHub.state).indexOf(TOKEN) < 0 && w.__logs.join().indexOf(TOKEN) < 0);
  });

  // the open form's list is what the next key turns on: it follows the rows
  await scenario("github: Remove and Enable while Update key is open", async function () {
    const seen = [], less = (st, name) => Object.assign(st, { repos: st.repos.filter((r) => r.full_name !== name) });
    let answer = less(gh(), "octo/lib");
    const w = await ghPage(null, { "/api/github/repos": () => answer, "/api/github/connect": (u, init) => { seen.push(JSON.parse(init.body)); return HIT_GH; } });
    const ta = () => card(w).querySelector("textarea[data-gh-repos]"), send = async () => {
      card(w).querySelector("input[data-gh-token]").value = TOKEN; await press(w, btn(w, "check")); return seen[seen.length - 1].repos; };
    const type = (v) => { ta().value = v; ta().dispatchEvent(new Event("input", { bubbles: true })); };
    await press(w, btn(w, "update-key"));
    type("  octo/site \nOcto/Lib\nocto/library\nocto/new");
    await press(w, btn(w, "repo-off", "octo/lib"));
    T.check("github: a removed repository leaves the open list, every other line as typed", ta().value === "  octo/site \nocto/library\nocto/new", ta().value);
    T.check("github: ...so the new key does not turn it on again", JSON.stringify(await send()) === '["octo/site","octo/library","octo/new"]', seen);
    type("https://github.com/octo/off.git\nocto/site, octo/off,octo/new");
    answer = less(gh(), "octo/off");
    await press(w, btn(w, "repo-off", "octo/off"));
    T.check("github: ...in a pasted address and in a line with commas too", ta().value === "octo/site,octo/new", ta().value);
    answer = HIT_GH;
    await press(w, btn(w, "repo-off", "octo/site"));
    T.check("github: a Remove that failed leaves the list alone", ta().value === "octo/site,octo/new", ta().value);
    // the other way round: enabled from its row, it must not be dropped by the new key
    answer = gh({ repos: rows().map((r) => r.full_name === "octo/kept" ? row("octo/kept", { prepared: true }) : r), added: { full_name: "octo/kept", enabled: true, enable_blocked: null } });
    await press(w, btn(w, "repo-on", "octo/kept"));
    T.check("github: one enabled from its row joins the open list", JSON.stringify(await send()) === '["octo/site","octo/new","octo/kept"]', seen[seen.length - 1]);
  });

  // a new key turns on every listed repository: the ones that are off are named
  await scenario("github: what the new key turns on", async function () {
    const w = await ghPage();
    await press(w, btn(w, "update-key"));
    const off = () => card(w).querySelector("[data-gh-off]"), ta = card(w).querySelector("textarea[data-gh-repos]");
    const type = (v) => { ta.value = v; ta.dispatchEvent(new Event("input", { bubbles: true })); };
    T.check("github: the form names what is off and would be turned on", !off().hidden &&
      txt(off()) === "Off now, and turned on with the new key: octo/off. Take a line out if you do not want that.", txt(off()));
    T.check("github: ...under the field, and read with it", off().previousElementSibling.id === "ghcard-repos-help" &&
      ta.getAttribute("aria-describedby") === "ghcard-repos-help ghcard-repos-off" && off().id === "ghcard-repos-off");
    type("octo/site\nocto/lib");
    T.check("github: ...it goes when the line is taken out", off().hidden && txt(off()) === "", txt(off()));
    type("octo/site\nocto/off\nOcto/Kept");
    T.check("github: ...and follows what is typed", !off().hidden && /: octo\/off, octo\/kept\. /.test(txt(off())), txt(off()));
    const w2 = await ghPage(gh({ repos: [row("octo/site"), row("octo/off", { enabled: false, enable_blocked: "It runs a workflow with secrets." })] }));
    await press(w2, btn(w2, "update-key"));
    T.check("github: a blocked one is not promised", /^Off now, and turned on with the new key unless still blocked: octo\/off\./.test(txt(card(w2).querySelector("[data-gh-off]"))),
      txt(card(w2).querySelector("[data-gh-off]")));
    const w3 = await ghPage(gh({ connected: false, repos: [] }));
    T.check("github: the first connect form has no such line", !!card(w3).querySelector("textarea[data-gh-repos]") && !card(w3).querySelector("[data-gh-off]"));
  });

  // while a key is being checked the other owner actions wait; Pause does not
  await scenario("github: a check in flight", async function () {
    let done; const gate = new Promise((r) => { done = r; });
    const w = await ghPage(null, { "/api/github/connect": () => gate });
    await press(w, btn(w, "update-key"));
    card(w).querySelector("input[data-gh-token]").value = TOKEN;
    await press(w, btn(w, "check"));
    T.check("github: during a check Remove, Disconnect and Update key wait", ["repo-off", "disconnect", "update-key"].every((a) => btn(w, a).disabled));
    T.check("github: ...Pause GitHub writes does not", !card(w).querySelector('input[data-gh="pause"]').disabled);
    done({ __status: 409, body: { ok: false, error: "busy", hint: "Hermes is already checking with GitHub. Try again in a moment." } });
    await w.__tick(16);
    T.check("github: ...and they come back", !btn(w, "disconnect").disabled &&
      /already checking with GitHub/.test(txt(card(w).querySelector(".ghc .gh-err"))));
  });

  // ---- world-13: the first line under the tags ----------------------------
  await scenario("github: row spacing", async function () {
    const w = await ghPage();
    const css = w.document.getElementById("gh-css").textContent;
    T.check("github: the first line under a row's tags has 4px, the others stay together",
      /\.gh-row-l\+\.gh-row-d\{margin-top:4px\}/.test(css) && /\.gh-row-d\{[^}]*margin-top:0/.test(css));
    T.check("github: a code chip fits its 16px line", /\.gh-row-d \.gh-code\{padding:0 4px\}/.test(css));
  });

  // ---- world-7: the other three cards -------------------------------------
  await scenario("a failure inside the dashboard", async function () {
    const w = page(["aux_onboarding.js", "aux_network.js"], { "/api/network/last": { ok: true, last: {} },
      "/api/claude/escalate": { enabled: false }, "/api/claude/foryou": { ok: true, enabled: false },
      "/api/watchtower": post(() => HIT, { ok: true, master: { briefings: true, news: false }, recent: [] }) });
    await open(w);
    const i = Array.from(card(w, "network").querySelectorAll("input[type=checkbox]")).filter((x) => x.getAttribute("data-pref") === "news")[0];
    i.checked = true;
    i.dispatchEvent(new Event("change", { bubbles: true }));
    await w.__tick(16);
    const said = txt(card(w, "network").querySelector(".neterr-live"));
    T.check("network: a failed switch says the dashboard hit an error", /^Could not change .+: the dashboard hit an error\.$/.test(said), said);

    const a = page(["aux_appleapps.js"], { "/api/apple_apps": post(() => HIT, { ok: true, reminders: false, notes: false }) });
    await open(a);
    await press(a, card(a, "appleapps").querySelector(".aasw"));
    const e = txt(card(a, "appleapps").querySelector(".aaerr"));
    T.check("appleapps: a failed save says the dashboard hit an error", e === "Not saved: the dashboard hit an error.", e);

    const g = page(["aux_google.js"], { "/api/google/status": { ok: true, connected: true, has_client_secret: true, scopes: [], missing_features: [] },
      "/api/google/disconnect": HIT });
    await open(g);
    await press(g, card(g, "google").querySelector("#gc-disc"));
    const d = Array.from(card(g, "google").querySelectorAll("[role=alert]")).map(txt).join();
    T.check("google: a failed Disconnect says the dashboard hit an error", d === "Not disconnected: the dashboard hit an error.", d);
  });

  // ---- world-12: one order for a switch and its word ----------------------
  await scenario("network: the word before the switch", async function () {
    const src = read("aux_network.js");
    T.check("network: in the card the word comes before the track, on the right edge",
      /SEL \+ " \.onb-sw-l\{order:-1;text-align:right;/.test(src));
    T.check("network: the first-run sheet keeps its own order", !/\.onb-sw-l\{[^}]*order:/.test(read("aux_onboarding.js")));
  });

  // ---- world-8, 9, 10: the Google steps -----------------------------------
  await scenario("google: the steps", async function () {
    const URL_ = "https://accounts.google.com/o/oauth2/auth?client_id=x&state=<b>";
    const secrets = [];
    let status = { ok: true, connected: false, has_client_secret: false, awaiting_code: false };
    const w = page(["aux_google.js"], { "/api/google/status": () => status,
      "/api/google/client_secret": (u, init) => { secrets.push(JSON.parse(init.body)); return { ok: true }; },
      "/api/google/auth_url": { ok: true, auth_url: URL_ } });
    await open(w);
    const q = (s) => card(w, "google").querySelector(s);
    await press(w, q("#gc-go"));
    const box = q("#gc-secret");
    const cut = '{"installed":{"client_id":"abc","client_sec';
    box.value = cut;
    await press(w, q("#gc-save"));
    const err = () => Array.from(card(w, "google").querySelectorAll(".gc-err"));
    T.check("google: a paste that is not JSON stays in its box", q("#gc-secret") === box && box.value === cut, q("#gc-secret").value);
    T.check("google: ...and the reason is said once, in that step", err().length === 1 && err()[0].getAttribute("role") === "alert" &&
      /isn’t valid JSON/.test(txt(err()[0])) && err()[0].closest(".gc-step").contains(q("#gc-save")), err().map(txt));
    await press(w, q("#gc-save"));
    T.check("google: a second press does not stack it, and nothing was sent", err().length === 1 && secrets.length === 0);
    box.value = '{"installed":{"client_id":"abc"}}';
    status = Object.assign({}, status, { has_client_secret: true });
    await press(w, q("#gc-save"));
    T.check("google: the whole file is sent, and then kept nowhere", secrets.length === 1 && !q("#gc-secret") &&
      card(w, "google").innerHTML.indexOf("client_id") < 0 && err().length === 0);
    T.check("google: before the consent page there is no link to copy", !!q("#gc-consent") && !q("#gc-copy") && !q("#gc-urlbox"));
    status = Object.assign({}, status, { awaiting_code: true });
    await press(w, q("#gc-consent"));
    T.check("google: the step that waits for the browser has Copy link and the address", !!q("#gc-finish") && !!q("#gc-copy") &&
      txt(q("#gc-copy")) === "Copy link" && txt(q("#gc-urlbox")) === URL_, txt(q("#gc-urlbox")));
    T.check("google: ...beside Get a fresh link", q("#gc-copy").parentNode === q("#gc-back").parentNode);
    let copied = null;
    Object.defineProperty(w.navigator, "clipboard", { configurable: true, value: { writeText: (t) => { copied = t; return Promise.resolve(); } } });
    await press(w, q("#gc-copy"));
    T.check("google: Copy link copies that address", copied === URL_, copied);
    // a page opened while Google is waiting has no address of its own
    const w2 = page(["aux_google.js"], { "/api/google/status": status });
    await open(w2);
    await press(w2, card(w2, "google").querySelector("#gc-go"));
    T.check("google: with no address known, only a fresh link is offered", !!card(w2, "google").querySelector("#gc-back") &&
      !card(w2, "google").querySelector("#gc-copy") && !card(w2, "google").querySelector("#gc-urlbox"));
    const css = Array.from(w.document.querySelectorAll("style")).map((s) => s.textContent).join("") + card(w, "google").innerHTML;
    T.check("google: the read-only note keeps 12px to the line under it", /\.gc-note\{[^}]*margin:12px 0;/.test(css));
  });

  T.done();
})().catch((e) => { console.log("  FAIL threw " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
