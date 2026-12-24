// Settings audit 2026-12-21, key "autonomy" — Permissions & Trust, Shortcuts
// and Watchtower.
//
//   the lists    the date starts at the card's edge in a track as wide as the
//                longest one; the command, the summary and the digest can be
//                read whole; a policy change reads as words
//   Trust        one save per rule at a time, a refusal goes back to what is
//                stored; a policy file that cannot be read offers no re-trust
//   Shortcuts    the tier is the one the server sent; the confirm quotes the
//                request alone; no jargon
//   Watchtower   the evening warning has one home; the head count follows a
//                switch; what is typed in "Add a watch" outlives a redraw; a
//                number the server cannot use is not sent; one write per row,
//                never on the second click of a double-click; codes in words
//   Show all     measured, not guessed from the length; there only while lines
//                are hidden; its target never covers the text above it
//   a slow or dropped answer
//                what is typed while an Add is out is kept, and the keyboard;
//                a refused reaction goes back to what is stored; a request the
//                policy now refuses offers Deny alone
//
// The REAL index.html and aux_*.js on the mini DOM.
"use strict";
const fs = require("fs"), path = require("path");
const { bootDashboard, computedValue, harness } = require("./_a11y_dom.js");
const T = harness("settings autonomy");
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const src = (f) => fs.readFileSync(path.join(REPO, "dashboard", f), "utf8");
const css = (w, el, p, width) => { const r = el && computedValue(w, el, p, null, { width: width || 1440 }); return r ? r.value : "(unset)"; };
const settle = async (w) => { for (let i = 0; i < 6; i++) await w.__tick(); };
const copy = (x) => JSON.parse(JSON.stringify(x));
const HIT = { __status: 500, body: { ok: false, error: "internal: OSError: [Errno 28] No space left" } };
const day = 86400, at = Math.floor(Date.now() / 1000);
const LONG = "find /Users/me/Library/Caches -type f -name '*.tmp' " + "&& echo step ".repeat(30) + "&& echo the-end";
const FOUR = 'grep -rn "needle" /Users/me/Projects/site/src '.repeat(7).slice(0, 304);   // four lines of 80
const CUT = 'python3 -c "print(1)"; '.repeat(90).slice(0, 2000);                       // as the log keeps it
const NEWS = "Breaking\n" + [1, 2, 3, 4].map((n) => "- [Headline " + n + "](https://example.com/" + "a".repeat(220) + n + ")").join("\n");
const WARN = "The evening wrap at 10:30 PM falls inside quiet hours, so it will never be sent.";

const CLASSES = [
  { id: "file-perms", label: "File permissions & ownership", risk: "med", tier: "ask", patterns: [], auto_allowed: true },
  { id: "git-destructive", label: "Git history & working tree", risk: "high", tier: "ask", patterns: [], auto_allowed: true },
  { id: "shortcuts-run", label: "macOS Shortcuts runs", risk: "med", tier: "ask", patterns: [], auto_allowed: false }];
const PERM = { ok: true, exists: true, trusted: true, sha: "s1", classes: CLASSES, patterns: { "kill a process": "never", "disk copy": "never" },
  recent: [
    { ts: at - 60, action: "asked", pattern_key: "script execution via -e/-c flag", command: "python3 -c \"\nimport os\n\"" },
    { ts: at - 90, action: "user-approve", pattern_key: "delete in root path", command: LONG },
    { ts: at - 400 * day, action: "policy-change", op: "set_class", class: "file-perms", tier: "never" },
    { ts: at - 400 * day, action: "policy-change", op: "set_pattern", pattern_key: "disk copy", tier: "ask" },
    { ts: at - 400 * day, action: "policy-change", op: "clear_pattern", pattern_key: "kill a process" },
    { ts: at - 400 * day, action: "policy-change", op: "retrust" },
    { ts: at - 401 * day, action: "asked", pattern_key: "four lines", command: FOUR },
    { ts: at - 402 * day, action: "asked", pattern_key: "cut", command: CUT }] };
const risk = { level: "low", label: "Low", desc: "Starts a timer" };
const SC = { ok: true, available: true,
  pending: [{ ticket: "t1", name: "Lights", input: "" }, { ticket: "t2", name: "Doors", input: "" }],
  shortcuts: [{ id: "a", name: "Asks", exposed: true, tier: "ask", risk }, { id: "n", name: "Never", exposed: true, tier: "never", risk },
    { id: "g", name: "Gone", exposed: true, missing: true, tier: null, risk }, { id: "p", name: "Pend", exposed: true, tier: "ask", risk, last_run: { ts: at - 60, status: "pending" } }],
  recent: [{ ts: at - 60, status: "pending", name: "Asks", summary: "approval requested · Asks" }, { ts: at - 400 * day, status: "done", name: "Asks", summary: "x".repeat(300) }] };
const DIGEST = "Midday pulse\nMarkets\n- SPY -2.4%\n- NVDA +5.6%\n- BTC -3.1%\nAI\n- one\n- two\n- three";
const WT = { ok: true, quiet_hours: { start: "22:00", end: "07:00" }, daily_cap: 20, brief: { enabled: true, hour: 8, minute: 0 }, midday: { enabled: true, hour: 15, minute: 0 },
  evening: { enabled: true, hour: 22, minute: 30 }, evening_warning: WARN, breaking: { enabled: true, cap: 5 }, master: { briefings: true, news: true }, web_research: { enabled: false },
  rules: ["r1", "r2", "r3"].map((id, i) => ({ id, type: "ticker_move", params: { symbol: "S" + i, threshold: 5 }, enabled: i < 2, cooldown_min: 60 })),
  stats: {}, recent: [
    { ts: at - 60, type: "ticker_move", label: "NVDA ±5%", text: "NVDA ±5%\nNVDA +5.6%", suppressed: "", reaction: "useful" },
    { ts: at - 90, type: "midday_brief", label: "Midday pulse", text: DIGEST, suppressed: "", reaction: "" },
    { ts: at - 95, type: "agent", label: "Short", text: "Short\nline one\nline two", suppressed: "", reaction: "" },
    { ts: at - 96, type: "agent", label: "Breaking", text: NEWS, suppressed: "", reaction: "" }]
    .concat(["quiet_hours", "daily_cap", "not_noteworthy", "deliver_failed", "some_new_code"].map((s, i) => ({ ts: at - 400 * day - i, type: "x", label: "L" + i, text: "", suppressed: s, reaction: "" }))) };

(async function main() {
  const posts = [], gets = { perm: 0, sc: 0, wt: 0 };
  const now = { perm: copy(PERM), sc: copy(SC), wt: copy(WT), post: { ok: true } };
  const route = (k) => (u, init) => {
    if ((init || {}).method !== "POST") { gets[k]++; return copy(now[k]); }
    posts.push(JSON.parse(init.body));
    return typeof now.post === "function" ? now.post(posts[posts.length - 1]) : now.post;
  };
  const w = await bootDashboard({ aux: ["aux_settings_shell.js", "aux_watchtower.js", "aux_trust.js", "aux_shortcuts.js"],
    routes: { "/api/permissions": route("perm"), "/api/watchtower": route("wt"), "/api/shortcuts": route("sc"), "/api/shortcuts/config": route("sc"), "/api/shortcuts/run": route("sc") } });
  const d = w.document, asked = [];
  let yes = true;
  w.confirm = (t) => { asked.push(t); return yes; };
  const tp = () => d.getElementById("mind-extra-trust"), sb = () => d.getElementById("mind-extra-shortcuts"), wt = () => d.getElementById("mind-extra-watchtower");
  const all = (el, s) => Array.from(el.querySelectorAll(s));
  const text = (el, s) => all(el, s).map((x) => x.textContent.trim());
  const hold = () => { let free; const p = new Promise((r) => { free = r; }); now.post = () => p; return (v) => free(v); };
  const click = async (el, detail) => { w.__click(el, { detail: detail || 1 }); await settle(w); };
  const flush = async () => { await settle(w); w.__flushTimers(3); await settle(w); };
  // a layout for the two lists: `cols` characters to a line, none while closed
  let cols = 0;
  Object.defineProperty(Object.getPrototypeOf(Object.getPrototypeOf(d.body)), "__scrollHeight", { configurable: true, get() {
    const h = this.classList.contains("wt-fx") ? 18 : this.classList.contains("tp-dcmd") ? 16 : 0;
    return cols && h ? h * this.textContent.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / cols)), 0) : 0;
  } });
  const layout = (n) => { cols = n; (w.__ros || []).forEach((r) => { if ((r.t || []).some((t) => (tp() || d.body).contains(t) || (wt() || d.body).contains(t))) r.cb([]); }); };
  const shown = (b) => !!b && css(w, b, "display") !== "none";
  w.__run("setView('mind')"); await settle(w); await w.mindExtras(); await settle(w);
  const show = async (s) => { w.settingsShow(s); await settle(w); };
  await show("sec-permissions");

  // ---- the lists: dates at the edge, in a track as wide as the longest -----
  const tracks = [["Trust", tp, ".tp-log", ".tp-dtime"], ["Shortcuts", sb, ".sb-log", ".sb-dtime"], ["Watchtower", wt, ".wt-log", ".wt-ft"]];
  for (const [name, card, log, time] of tracks) {
    const l = card().querySelector(log), el = card().querySelector(time), wide = Math.max(...text(card(), time).map((x) => x.length));
    T.check(name + ": the date track is as wide as the longest date, no wider", l && wide > 8 && new RegExp("--tw:\\s*" + wide + "\\b").test(l.getAttribute("style")) && css(w, el, "width") === "calc(var(--tw)*1ch)", [wide, l && l.getAttribute("style"), css(w, el, "width")]);
    T.check(name + ": ...and the date starts at its left edge, on one line", !/right/.test(css(w, el, "text-align")) && css(w, el, "white-space") === "nowrap" && css(w, el, "font-family") === "var(--mono)", css(w, el, "text-align"));
  }
  const rows = () => all(tp(), ".tp-log .tp-drow");
  // autonomy-0
  T.check("Trust: the rule's name is only as wide as it needs", /^0 1 auto$/.test(css(w, rows()[0].querySelector(".tp-dkey"), "flex")), css(w, rows()[0].querySelector(".tp-dkey"), "flex"));
  T.check("Trust: a command keeps its lines and wraps", css(w, rows()[0].querySelector(".tp-dcmd"), "white-space") === "pre-wrap" && css(w, rows()[0].querySelector(".tp-dcmd"), "text-overflow") !== "ellipsis");
  const tmore = (i) => rows()[i].querySelector(".tp-more"), clamp = (i) => css(w, rows()[i].querySelector(".tp-dcmd"), "-webkit-line-clamp");
  T.check("Trust: drawn in a closed panel, nothing is cut and nothing offers more", [0, 1, 6, 7].every((i) => !shown(tmore(i)) && clamp(i) !== "4"));
  layout(80);
  T.check("Trust: a short command has no Show all", !shown(tmore(0)));
  T.check("Trust: ...nor has one of 304 characters whose four lines all show", FOUR.length === 304 && !shown(tmore(6)) && clamp(6) !== "4");
  layout(60);
  T.check("Trust: ...until the card is too narrow for it", shown(tmore(6)) && clamp(6) === "4");
  layout(80);
  T.check("Trust: a long command is all there, not its first 200 characters", rows()[1].querySelector(".tp-dcmd").textContent === LONG, rows()[1].querySelector(".tp-dcmd").textContent.length);
  const more = tmore(1);
  T.check("Trust: ...cut to four lines under a real button", shown(more) && more.tagName === "BUTTON" && more.getAttribute("aria-expanded") === "false" && css(w, rows()[1].querySelector(".tp-dcmd"), "-webkit-line-clamp") === "4");
  if (more) await click(more);
  T.check("Trust: Show all opens it", more && more.getAttribute("aria-expanded") === "true" && more.textContent === "Show less" && css(w, rows()[1].querySelector(".tp-dcmd"), "-webkit-line-clamp") !== "4");
  layout(75);
  T.check("Trust: ...and it stays open when the card changes width", shown(more) && more.textContent === "Show less" && clamp(1) !== "4");
  T.check("Trust: a command the log cut says so, and only that one", /The log keeps the first 2,000 characters/.test(rows()[7].textContent) && (tp().textContent.match(/The log keeps/g) || []).length === 1, rows()[7].textContent.slice(-60));
  more.focus();
  let there = null;                     // a browser cannot focus a button that is not shown yet
  d.addEventListener("focusin", (e) => { there = shown(e.target); }, { once: true });
  await w.trustPanel(true); await settle(w);
  T.check("Trust: a redraw measures again, then leaves the keyboard on Show all", there === true && shown(tmore(1)) && d.activeElement === tmore(1), [there, d.activeElement && d.activeElement.className]);
  // what is narrow is the page beside the sidebar, not the window
  const cmd = rows()[1].querySelector(".tp-dtext"), at = (el, prop, width, page) => (computedValue(w, el, prop, null, { width: width, page: page }) || {}).value;
  T.check("Trust: on a narrow page the command takes the next line, in any window", [660, 1440].every((n) => at(cmd, "flex", n, 660) === "0 0 100%" && at(rows()[1], "flex-wrap", n, 660) === "wrap"));
  T.check("Trust: ...and on a wide one it stays beside its label", [660, 1440].every((n) => at(cmd, "flex", n, 900) !== "0 0 100%" && at(rows()[1], "flex-wrap", n, 900) !== "wrap"));
  // autonomy-14
  T.check("Trust: a policy change reads as words", JSON.stringify(rows().slice(2, 6).map((r) => r.querySelector(".tp-dkey").textContent)) ===
    JSON.stringify(["File permissions & ownership: Never", "disk copy: Ask", "kill a process cleared", "Policy re-trusted"]), rows().slice(2).map((r) => r.textContent));
  T.check("Trust: ...and has the room of the command", /^1/.test(css(w, rows()[2].querySelector(".tp-dkey"), "flex")) && css(w, rows()[2].querySelector(".tp-dkey"), "max-width") === "none");

  // ---- autonomy-3: one save per rule ---------------------------------------
  const row = (c) => tp().querySelector('.tp-row[data-class="' + c + '"]');
  const seg = (c, t) => row(c).querySelector('b[data-tier="' + t + '"]');
  const tier = (c) => row(c).getAttribute("data-tier") + "/" + all(row(c), "b.on").map((b) => b.getAttribute("data-tier")).join();
  let go = hold(); posts.length = 0;
  await click(seg("git-destructive", "auto")); await click(seg("git-destructive", "never"));
  T.check("Trust: a second pick while the first is out sends nothing", posts.length === 1 && posts[0].tier === "auto", posts);
  T.check("Trust: ...and the rule says it is busy", row("git-destructive").querySelector(".tp-seg").getAttribute("aria-busy") === "true");
  go(HIT); await settle(w);
  T.check("Trust: a refusal goes back to the stored tier, and is no longer busy", tier("git-destructive") === "ask/ask" && row("git-destructive").querySelector(".tp-seg").getAttribute("aria-busy") !== "true", tier("git-destructive"));
  T.check("Trust: ...in words, at the rule", row("git-destructive").querySelector(".tp-eb").textContent === "Not saved: the dashboard hit an error", row("git-destructive").querySelector(".tp-eb").textContent);
  now.post = { __reject: "offline" }; await click(seg("git-destructive", "auto"));
  T.check("Trust: a dropped save is worded like a refused one", row("git-destructive").querySelector(".tp-eb").textContent === "Not saved: the dashboard did not answer" && tier("git-destructive") === "ask/ask", row("git-destructive").querySelector(".tp-eb").textContent);
  now.post = { ok: true, classes: CLASSES.map((c) => Object.assign({}, c, c.id === "git-destructive" ? { tier: "never" } : {})) };
  await click(seg("git-destructive", "never")); now.post = HIT; await click(seg("git-destructive", "ask"));
  T.check("Trust: after a save that worked, a refusal goes back to THAT tier", tier("git-destructive") === "never/never", tier("git-destructive"));

  // ---- autonomy-5: the shortcut's own tier -----------------------------------
  const item = (n) => all(sb(), "[data-id]").find((r) => r.textContent.indexOf(n) >= 0);
  T.check("Shortcuts: Ask reads as always ask, and can run", / · tier: always ask/.test(item("Asks").textContent) && !item("Asks").querySelector(".sb-run").disabled);
  T.check("Shortcuts: Never reads as blocked, with Run off", /blocked by your Trust setting \(Never\)/.test(item("Never").textContent) && !/always ask/.test(item("Never").textContent) && item("Never").querySelector(".sb-run").disabled, item("Never").textContent);
  T.check("Shortcuts: one that is gone claims no tier", !/tier:|Trust setting/.test(item("Gone").textContent), item("Gone").textContent);
  let reads = gets.sc; now.post = { ok: true, classes: CLASSES };
  await click(seg("file-perms", "auto"));
  T.check("Shortcuts: a save to another rule reads nothing again", gets.sc === reads);
  now.sc.shortcuts[0].tier = "never";
  await click(seg("shortcuts-run", "never"));
  T.check("Shortcuts: a save to the Shortcuts rule shows here at once", gets.sc === reads + 1 && /blocked by your Trust setting/.test(item("Asks").textContent), item("Asks").textContent);

  // ---- autonomy-6, 21, also-2 ------------------------------------------------
  T.check("Shortcuts: the receipt of a request reads Requested, in a neutral tag", text(sb(), ".sb-log .sb-badge")[0] === "Requested" && /--muted/.test(sb().querySelector(".sb-log .sb-badge").getAttribute("style")), text(sb(), ".sb-log .sb-badge"));
  T.check("Shortcuts: ...and so does the last run", /Last: [^·]+ · requested/.test(item("Pend").textContent) && !/· pending/.test(item("Pend").textContent), item("Pend").textContent);
  T.check("Shortcuts: the list is Recent shortcut runs", text(sb(), ".sb-sub").includes("Recent shortcut runs"), text(sb(), ".sb-sub"));
  T.check("Shortcuts: no jargon and no internal file name", !/\bbus\b|FINDINGS/.test(sb().textContent) && /is outside this gate\./.test(sb().textContent) && !/bus/.test(all(sb(), "[title]").map((x) => x.getAttribute("title")).join()));
  yes = true; now.post = { __reject: "offline" }; await click(item("Asks").querySelector(".sb-tog"));
  T.check("Shortcuts: a dropped switch is worded like a refused one", item("Asks").querySelector(".sb-status").textContent === "Not changed: the dashboard did not answer", item("Asks").querySelector(".sb-status").textContent);
  T.check("Shortcuts: a long summary wraps instead of being cut", css(w, sb().querySelector(".sb-dsum"), "white-space") !== "nowrap" && css(w, sb().querySelector(".sb-dsum"), "overflow-wrap") === "anywhere");
  T.check("Shortcuts: a long name wraps instead of being cut", css(w, sb().querySelector(".sb-name"), "white-space") !== "nowrap" && css(w, sb().querySelector(".sb-name"), "overflow-wrap") === "anywhere");

  // ---- autonomy-7 and ruling 1: Approve ------------------------------------
  asked.length = 0; yes = false; posts.length = 0;
  const pend = () => all(sb(), ".sb-pend");
  await click(pend()[0].querySelector(".sb-ok"));
  T.check("Shortcuts: the confirm quotes the request, not the buttons", asked.length === 1 && /Lights/.test(asked[0]) && !/Approve\s*Deny|Deny\s*$|ApproveDeny/.test(asked[0]), asked);
  yes = true;
  await click(pend()[1].querySelector(".sb-ok"), 2); await click(pend()[1].querySelector(".sb-no"), 2);
  T.check("Shortcuts: the second click of a double-click answers nothing", posts.length === 0, posts);

  // a request that waited while the class went to Never: the server refuses an
  // Approve (t_settings_autonomy.py), so there is none to press
  now.sc.pending[1].tier = "never"; await w.shortcutsRefresh(); await settle(w);
  T.check("Shortcuts: a request the policy now refuses offers Deny alone", !pend()[1].querySelector(".sb-ok") && !!pend()[1].querySelector(".sb-no") && /Doors.*blocked by your Trust setting \(Never\)/.test(pend()[1].textContent), pend()[1].textContent);
  T.check("Shortcuts: ...and the other one keeps both", !!pend()[0].querySelector(".sb-ok") && !/Trust setting/.test(pend()[0].textContent), pend()[0].textContent);
  now.post = { __status: 403, body: { ok: false, blocked: true, error: "blocked by permission policy: shortcuts-run:a → shortcuts-run is set to Never" } };
  await click(pend()[0].querySelector(".sb-ok"));
  T.check("Shortcuts: an Approve pressed too late says why, without the id", posts.length === 1 && /Lights.*Blocked by your Trust setting \(Never\) — nothing was run\./.test(sb().querySelector(".sb-answer").textContent), sb().querySelector(".sb-answer").textContent);

  // ---- autonomy-4: a policy file that is not a policy ----------------------
  now.perm.trusted = false; now.perm.policy_error = "malformed: Expecting ',' delimiter: line 12 column 5 (char 300)";
  await w.trustPanel(true); await settle(w);
  const ban = () => tp().querySelector(".tp-banner").textContent;
  T.check("Trust: a file that cannot be read says so, and that nothing was signed", /The policy file cannot be read \(line 12, column 5\)\./.test(ban()) && /Nothing was signed/.test(ban()) && !/Expecting|malformed/.test(tp().textContent), ban());
  T.check("Trust: ...and offers nothing to re-trust", !d.getElementById("tp-retrust"));
  now.perm.policy_error = null; await w.trustPanel(true); await settle(w);
  T.check("Trust: a readable edit still gets its review", !!d.getElementById("tp-retrust") && /Policy changed outside the dashboard/.test(ban()));
  // ...nor can anything be saved over one that cannot be opened: no review, no
  // save, and the policy is read again in case it can be by now
  now.perm.policy_error = "unreadable: [Errno 13] Permission denied"; await w.trustPanel(true); await settle(w);
  posts.length = 0; asked.length = 0; reads = gets.perm; now.perm.policy_error = null; now.perm.trusted = true;
  await click(seg("file-perms", "never"));
  T.check("Trust: a pick over a file that cannot be opened is not sent, and says so", posts.length === 0 && asked.length === 0 && row("file-perms").querySelector(".tp-eb").textContent === "Not saved: the policy file could not be read", [posts, asked, row("file-perms").querySelector(".tp-eb").textContent]);
  T.check("Trust: ...and the card reads the file again", gets.perm === reads + 1 && !tp().querySelector(".tp-banner"), gets.perm - reads);
  await w.trustPanel(true); await settle(w);
  // ruling 1: Clear
  posts.length = 0; now.post = { ok: true };
  await click(tp().querySelector("[data-pclear]"), 2);
  T.check("Trust: the second click of a double-click clears nothing", posts.length === 0, posts);

  // ---- Watchtower ----------------------------------------------------------
  await show("sec-proactive");
  const f = (id) => wt().querySelector("#" + id), ev = (el, t) => el.dispatchEvent(new w.Event(t, { bubbles: true }));
  const type = async (id, v, ans) => { now.post = ans; f(id).value = v; ev(f(id), "input"); f(id).dispatchEvent(new w.Event("blur")); await settle(w); };
  // autonomy-2
  const line = () => (f("wt-eve-warn") ? f("wt-eve-warn").textContent : "(none)");
  const eve = () => { let r = f("wt-eve-time"); while (r && !r.classList.contains("wt-ctl")) r = r.parentNode; return r; };
  T.check("Watchtower: on load the evening row says the wrap will never be sent", line() === WARN && eve().contains(f("wt-eve-warn")) && f("wt-eve-warn").getAttribute("role") === "status", line());
  await type("wt-eve-time", "18:00", { ok: true, evening: { enabled: true, hour: 18, minute: 0 } });
  T.check("Watchtower: ...until a time that can be sent is saved", line() === "", line());
  await type("wt-qh-start", "17:00", { ok: true, quiet_hours: { start: "17:00", end: "07:00" }, warning: WARN });
  T.check("Watchtower: quiet hours that swallow it say so there, once", line() === WARN && wt().textContent.split(WARN).length === 2, wt().textContent.split(WARN).length - 1);
  now.post = { ok: true, evening: { enabled: false, hour: 18, minute: 0 } }; await click(f("wt-eve-on")); await flush();
  T.check("Watchtower: its switch clears it", line() === "", line());
  now.post = { ok: true, evening: { enabled: true, hour: 18, minute: 0 }, warning: WARN }; await click(f("wt-eve-on")); await flush();
  T.check("Watchtower: ...and brings it back", line() === WARN, line());
  now.post = HIT; await click(f("wt-eve-on")); await flush();
  T.check("Watchtower: a refused save leaves it", line() === WARN, line());
  // autonomy-8
  const head = () => wt().querySelector("h2 .tiny").textContent, tog = () => wt().querySelector(".wt-row .wt-tog");
  T.check("Watchtower: the head counts the rules", head() === "3 rules · 2 on", head());
  now.post = { ok: true }; await click(tog()); await flush();
  T.check("Watchtower: a switched rule is counted at once", head() === "3 rules · 1 on", head());
  now.post = HIT; await click(tog()); await flush();
  T.check("Watchtower: a refused one is not", head() === "3 rules · 1 on", head());
  // autonomy-12, 15, 16
  T.check("Watchtower: Morning brief, whatever its hour", /Morning brief/.test(wt().textContent) && !/\b8 ?am/i.test(wt().textContent + src("aux_watchtower.js")) &&
    f("wt-brief-time").getAttribute("aria-label") === "Morning brief time" && f("wt-brief-on").getAttribute("aria-label") === "Morning brief");
  T.check("Watchtower: Tab reaches the time before the switch, as the eye does", [["wt-brief-time", "wt-brief-on"], ["wt-mid-time", "wt-mid-on"], ["wt-eve-time", "wt-eve-on"]].every(([a, b]) => {
    const k = all(f(a).parentNode, "*").map((x) => x.id); return k.indexOf(a) >= 0 && k.indexOf(a) < k.indexOf(b) && css(w, f(b), "order") !== "2"; }));
  T.check("Watchtower: a rule's facts are one line of text with even dots", !wt().querySelector(".wt-row .wt-sub").children.length && /^Stock move · cooldown 60m$/.test(wt().querySelector(".wt-row .wt-sub").textContent), wt().querySelector(".wt-row .wt-sub").innerHTML);

  // autonomy-9: the composer
  const typeSel = () => f("wt-type");
  f("wt-p-symbol").value = "AMD"; f("wt-p-threshold").value = "7.5"; ev(f("wt-p-threshold"), "input");
  now.post = { ok: true };
  await click(wt().querySelector("[data-mute]"));
  T.check("Watchtower: what was typed outlives a Mute", f("wt-p-symbol").value === "AMD" && f("wt-p-threshold").value === "7.5", [f("wt-p-symbol").value, f("wt-p-threshold").value]);
  typeSel().value = "system_metric"; ev(typeSel(), "change"); f("wt-p-value").value = "77";
  await w.watchtowerPanel(); await settle(w);
  T.check("Watchtower: ...with its type", typeSel().value === "system_metric" && f("wt-p-value") && f("wt-p-value").value === "77", typeSel().value);
  typeSel().value = "ticker_move"; ev(typeSel(), "change");
  T.check("Watchtower: ...and a change of type and back", f("wt-p-symbol").value === "AMD" && f("wt-p-threshold").value === "7.5");
  now.post = HIT; await click(f("wt-add")); await settle(w);
  T.check("Watchtower: a refused Add keeps it and says why", f("wt-p-symbol").value === "AMD" && f("wt-add-eb").textContent === "Not added: the dashboard hit an error", f("wt-add-eb").textContent);
  now.post = { ok: true }; await click(f("wt-add")); await settle(w);
  T.check("Watchtower: an Add that worked starts afresh", f("wt-p-symbol").value !== "AMD" && f("wt-p-threshold").value === "5", [f("wt-p-symbol").value, f("wt-p-threshold").value]);
  // typed while an Add is out
  f("wt-p-symbol").value = "SPY"; ev(f("wt-p-symbol"), "input");
  go = hold(); await click(f("wt-add"));
  f("wt-p-symbol").value = "QQQ"; ev(f("wt-p-symbol"), "input"); f("wt-p-symbol").focus();
  go({ ok: true }); await settle(w);
  T.check("Watchtower: what is typed while an Add is out is kept, and the keyboard with it", f("wt-p-symbol").value === "QQQ" && d.activeElement === f("wt-p-symbol"), [f("wt-p-symbol").value, d.activeElement && d.activeElement.id]);
  go = hold(); await click(f("wt-add"));
  typeSel().value = "system_metric"; ev(typeSel(), "change"); f("wt-p-value").focus();
  go({ ok: true }); await settle(w);
  T.check("Watchtower: ...and so is another type picked meanwhile", typeSel().value === "system_metric" && d.activeElement === f("wt-p-value"), [typeSel().value, d.activeElement && d.activeElement.id]);
  typeSel().value = "ticker_move"; ev(typeSel(), "change"); f("wt-p-symbol").value = "IWM"; ev(f("wt-p-symbol"), "input");
  go = hold(); await click(f("wt-add")); f("wt-p-symbol").focus(); go({ ok: true }); await settle(w);
  T.check("Watchtower: with nothing typed meanwhile the fields start afresh under the keyboard", f("wt-p-symbol").value !== "IWM" && d.activeElement === f("wt-p-symbol"), [f("wt-p-symbol").value, d.activeElement && d.activeElement.id]);
  // autonomy-10
  posts.length = 0;
  for (const [v, b] of [["", "wt-add"], ["0", "wt-add"], ["101", "wt-add"], ["-3", "wt-test"], ["", "wt-test"]]) {
    f("wt-p-threshold").value = v; await click(f(b));
    T.check("Watchtower: threshold “" + v + "”, " + b + ": not sent, said, kept", posts.length === 0 && f("wt-add-eb").textContent === "Enter a threshold from 0.1 to 100" && f("wt-p-threshold").value === v, [posts, f("wt-add-eb").textContent]);
  }
  const warned = () => f("wt-add-eb").textContent;
  f("wt-p-threshold").value = "0"; ev(f("wt-p-threshold"), "input");
  T.check("Watchtower: the message stays while the number still does not fit", /^Enter a threshold/.test(warned()), warned());
  f("wt-p-threshold").value = "0.5"; ev(f("wt-p-threshold"), "input");
  T.check("Watchtower: ...and goes once it does, before the next press", warned() === "" && posts.length === 0, warned());
  f("wt-p-threshold").value = ""; await click(f("wt-add"));
  typeSel().value = "rss_keyword"; ev(typeSel(), "change");
  T.check("Watchtower: ...and with the field it was about", warned() === "", warned());
  typeSel().value = "system_metric"; ev(typeSel(), "change"); f("wt-p-value").value = "200"; await click(f("wt-add"));
  T.check("Watchtower: a metric is a number from 0 to 100", posts.length === 0 && f("wt-add-eb").textContent === "Enter a value from 0 to 100", f("wt-add-eb").textContent);
  f("wt-p-value").value = "0"; await click(f("wt-test"));
  T.check("Watchtower: ...and 0 is one", posts.length === 1 && f("wt-add-eb").textContent === "", posts);

  // autonomy-11 and ruling 1
  await w.watchtowerPanel(); await settle(w);
  const mute = () => wt().querySelector("[data-mute]"), del = () => wt().querySelector("[data-del]");
  posts.length = 0; go = hold(); mute().focus();
  await click(mute()); await click(mute()); await click(del());
  T.check("Watchtower: one write per rule at a time", posts.length === 1 && posts[0].op === "mute_rule", posts);
  T.check("Watchtower: ...busy, not disabled, so the keyboard stays", mute().parentNode.getAttribute("aria-busy") === "true" && !mute().disabled && d.activeElement === mute());
  go(HIT); await settle(w);
  T.check("Watchtower: a refused Mute frees the row and says so", mute().parentNode.getAttribute("aria-busy") !== "true" && text(wt(), ".wt-row .wt-rowerr").join().indexOf("Not muted: the dashboard hit an error") >= 0, text(wt(), ".wt-rowerr"));
  posts.length = 0; asked.length = 0; now.post = { ok: true };
  await click(del(), 2); await click(mute(), 2);
  T.check("Watchtower: the second click of a double-click neither deletes nor mutes", posts.length === 0 && asked.length === 0, posts);

  // autonomy-13, 17, 19, 20
  const fires = () => all(wt(), ".wt-log .wt-fire"), said = () => text(wt(), ".wt-log .wt-fx").slice(4);
  T.check("Watchtower: why it was not sent, in words", JSON.stringify(said()) === JSON.stringify(["Not sent: quiet hours", "Not sent: daily cap reached", "Not sent: nothing noteworthy", "Not sent: Telegram delivery failed", "Not sent: some new code"]), said());
  T.check("Watchtower: only a failed delivery is red", all(wt(), ".wt-log .wt-fx").map((x) => css(w, x, "color") === "var(--bad-ink)").join() === "false,false,false,false,false,false,false,true,false");
  T.check("Watchtower: the last entry has no line under it", /none|^0/.test(css(w, fires()[fires().length - 1], "border-bottom")) && !/none/.test(css(w, fires()[0], "border-bottom")), css(w, fires()[fires().length - 1], "border-bottom"));
  T.check("Watchtower: a digest keeps its lines", css(w, fires()[1].querySelector(".wt-fx"), "white-space") === "pre-line" && fires()[1].querySelector(".wt-fx").textContent === DIGEST.split("\n").slice(1).join("\n"), fires()[1].querySelector(".wt-fx").textContent);
  const wmore = () => fires()[1].querySelector(".wt-more");
  T.check("Watchtower: ...a long one shows six of them", shown(wmore()) && css(w, fires()[1].querySelector(".wt-fx"), "max-height") === "108px" && !shown(fires()[2].querySelector(".wt-more")));
  T.check("Watchtower: four short headlines with long addresses have nothing to show", NEWS.length > 700 && !shown(fires()[3].querySelector(".wt-more")) && css(w, fires()[3].querySelector(".wt-fx"), "max-height") !== "108px");
  layout(10);
  T.check("Watchtower: ...until the card is too narrow for them", shown(fires()[3].querySelector(".wt-more")) && css(w, fires()[3].querySelector(".wt-fx"), "max-height") === "108px");
  layout(80);
  // its target: 40px, none of it over the line above
  for (const [name, b] of [["Trust", tmore(1)], ["Watchtower", wmore()]]) {
    const px = (v) => v.split(" ").map((x) => Math.abs(parseFloat(x))), inset = px((computedValue(w, b, "inset", "::after", { width: 1440 }) || { value: "99px" }).value);
    const margin = name === "Trust" ? px(css(w, b, "margin"))[0] : px(css(w, b, "margin-top"))[0], pad = px(css(w, b, "padding"))[0];
    T.check(name + ": Show all's target stays off the text above and is 40px high", inset[0] <= margin && inset[0] + (inset.length > 2 ? inset[2] : inset[0]) + 2 * pad + parseFloat(css(w, b, "line-height")) >= 40, [inset, margin, pad]);
  }
  if (wmore()) await click(wmore());
  T.check("Watchtower: ...and Show all the rest", wmore() && wmore().getAttribute("aria-expanded") === "true" && css(w, fires()[1].querySelector(".wt-fx"), "max-height") !== "108px");
  T.check("Watchtower: a long name wraps inside its column", css(w, wt().querySelector(".wt-fl"), "overflow-wrap") === "anywhere");

  // autonomy-18
  const rb = (i) => all(fires()[i], ".wt-rb"), press = (i) => rb(i).map((b) => b.getAttribute("aria-pressed")).join();
  T.check("Watchtower: once one is given both show, the given one pressed", rb(0).every((b) => css(w, b, "opacity") === "1") && press(0) === "true,false", [rb(0).map((b) => css(w, b, "opacity")), press(0)]);
  T.check("Watchtower: ...and stay out of the way before that", rb(1).every((b) => css(w, b, "opacity") === "0") && press(1) === "false,false");
  now.post = HIT; await click(rb(0)[1]);
  T.check("Watchtower: a refused one goes back", press(0) === "true,false" && rb(0)[0].classList.contains("on-useful"), press(0));
  // two quick presses, both refused: back to what is stored, not to the first press
  const wait = []; now.post = () => new Promise((r) => wait.push(r));
  await click(rb(2)[0]); await click(rb(2)[1]);
  wait.forEach((r) => r(HIT)); await settle(w);
  T.check("Watchtower: two refused presses in a row leave no mark", wait.length === 2 && press(2) === "false,false" && !rb(2)[0].parentNode.classList.contains("is-marked"), press(2));
  wait.length = 0; await click(rb(2)[0]); await click(rb(2)[1]);
  wait[0]({ ok: true }); await settle(w); wait[1](HIT); await settle(w);
  T.check("Watchtower: ...and a stored one then a refused one leave the stored one", press(2) === "true,false", press(2));
  now.post = { ok: true }; await click(rb(1)[1]);
  T.check("Watchtower: a given one is pressed", press(1) === "false,true" && rb(1).every((b) => css(w, b, "opacity") === "1"), press(1));

  // a shortcut's key is its class and an id; the command beside it has the name
  const SK = "shortcuts-run:11111111-2222-4333-8444-555555555555";
  now.perm.recent = [{ ts: at, action: "asked", pattern_key: SK, command: 'shortcuts run "Lights"' }, { ts: at, action: "asked", pattern_key: SK, command: "" }];
  await w.trustPanel(true); await settle(w);
  const kk = rows().map((r) => r.querySelector(".tp-dkey"));
  T.check("Trust: a shortcut's row says what it is, its id in the tooltip", kk[0].textContent === "macOS Shortcuts runs" && kk[0].title === SK && /Lights/.test(rows()[0].textContent), [kk[0].textContent, kk[0].title]);
  T.check("Trust: ...and with no command to name it, the id stays in sight", kk[1].textContent === SK, kk[1].textContent);
  T.done();
})().catch((e) => { console.error(e); T.check("the suite ran to its end", false, e && e.stack); T.done(); });
