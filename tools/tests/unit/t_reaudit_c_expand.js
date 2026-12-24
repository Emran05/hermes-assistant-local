// t_reaudit_c_expand.js — re-audit 2026-12-21, the pop-outs of expand.js:
//   * a save that was refused is said by its control (role=alert), what was
//     typed stays, and the list never shows a change that was not saved
//   * after a save or a Retry that redraws a control, the keyboard stays on
//     that control, the next one or the title, never on the page body
//   * big numbers pick their unit after rounding and carry separators; a date
//     in another year names it; line icons are 1.5 strokes; a focused field
//     shows the iris edge
// Runs the REAL index.html + expand.js in the mini DOM; no dashboard. Every
// answer is a fixture in the server's shapes.
"use strict";
const { bootDashboard, harness, computedValue } = require("./_a11y_dom.js");
const T = harness();

(async function main() {
  const answers = {}, posts = [];
  let post = null;          // what the next POSTs answer; null = saved
  let extra = {};
  const answer = (path) => (u, o) => {
    if (!o || o.method !== "POST") return path === "/api/tasks" ? {} : { ok: true };
    posts.push({ path, body: o.body });
    if (post) return typeof post === "function" ? post() : post;
    if (path === "/api/tasks") {
      const b = JSON.parse(o.body), t = answers.tasks.tasks;
      if (b.op === "add") t.unshift({ id: "n" + posts.length, text: b.text, done: false, ts: 1 });
      if (b.op === "toggle") t.forEach((x) => { if (x.id === b.id) x.done = !x.done; });
      if (b.op === "delete") answers.tasks.tasks = t.filter((x) => x.id !== b.id);
      if (b.op === "clear_done") answers.tasks.tasks = t.filter((x) => !x.done);
    }
    if (path === "/api/access") {
      const b = JSON.parse(o.body), f = answers.folders.folders;
      answers.folders.folders = b.op === "remove" ? f.filter((x) => x.path !== b.path) : f.concat([{ path: b.path, exists: true }]);
    }
    if (path === "/api/settings") {
      const b = JSON.parse(o.body), m = answers.markets;
      if (b.tickers && m) { m.tickers = b.tickers; m.watchlist = b.tickers.map((s) => quote(s, (b.starred_tickers || m.starred).indexOf(s) >= 0)); }
      if (b.starred_tickers && m) m.starred = b.starred_tickers;
    }
    return { ok: true };
  };
  const down = () => { throw new TypeError("Failed to fetch"); };
  const quote = (s, on) => ({ symbol: s, name: s + " Inc.", price: 10, prev: 9, chg: 1, pct: 1, spark: [1, 2], removable: true, starred: !!on });
  const w = await bootDashboard({
    before: (win) => { delete win.toast; },
    aux: ["expand.js"],
    routes: {
      "/api/expand": (u) => JSON.parse(JSON.stringify(answers[/id=([\w%]+)/.exec(u)[1]] || {})),
      "/api/tasks": answer("/api/tasks"), "/api/access": answer("/api/access"),
      "/api/settings": answer("/api/settings"), "/api/briefing/refresh": answer("/api/briefing/refresh"),
      "/api/mind_extra": () => extra
    }
  });
  const d = w.document, body = () => d.querySelector("#wpop-sheet .w-body");
  const q = (s) => body().querySelector(s), all = (s) => [].slice.call(body().querySelectorAll(s));
  const act = () => d.activeElement;
  const settle = async (n) => { for (let i = 0; i < (n || 8); i++) await w.__tick(); };
  const said = () => (all(".xp-err")[0] || { textContent: "" }).textContent;
  const key = (el, k, o) => el.dispatchEvent(new w.KeyboardEvent("keydown", Object.assign({ key: k, bubbles: true, cancelable: true }, o || {})));
  const press = async (el) => { el.focus(); w.__click(el); await settle(); };
  async function open(id, exp) {
    post = null; posts.length = 0; answers[id] = exp;
    w.__hubfix = { widgets: {} }; w.__run("lastHub=__hubfix");
    await w.openPop(id); await settle();
  }
  async function step(name, fn) {
    console.log(name);
    try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
  }
  const TASKS = () => ({ rich: true, available: true, tasks: ["a", "b", "c"].map((i) => ({ id: i, text: "Task " + i, done: i === "c", ts: 1 })) });

  await step("Settings › Insights Retry", async function () {
    const FAIL = { skill_usage_error: "x", model_mix_error: "x", tokens_error: "x" };
    extra = FAIL; w.__run("setView('mind')"); await settle(14); await w.mindExtras(); await settle();
    const card = () => d.getElementById("mind-extra-skills");
    await press(card().querySelector(".mx-retry")); await settle(12);
    T.check("still failing: the keyboard is on the new Retry", !!card().querySelector(".mx-retry") && act() === card().querySelector(".mx-retry"), act().tagName);
    extra = { no_state: true, skills: [], models: [], fuel: [] };
    await press(card().querySelector(".mx-retry")); await settle(12);
    T.check("answered: the keyboard is on the card's heading", !card().querySelector(".mx-retry") && act() === card().querySelector("h2"), act().tagName);
  });

  await step("Tasks", async function () {
    await open("tasks", TASKS());
    let f = q(".tk-new"); f.value = "Water the plants"; f.focus(); key(f, "Enter"); await settle();
    T.check("add: the task is saved, the field is empty and keeps the keyboard", posts[0].body === '{"op":"add","text":"Water the plants"}' &&
      /Water the plants/.test(body().textContent) && act() === q(".tk-new") && q(".tk-new").value === "", [posts, act().tagName]);
    q(".tk-new").value = "half a th";
    await press(q('.tk-chk[data-id="a"]'));
    T.check("toggle: the keyboard stays on that task's check", act() === q('.tk-chk[data-id="a"]'), act().outerHTML && act().outerHTML.slice(0, 80));
    T.check("...and what was being typed is still there", q(".tk-new").value === "half a th", q(".tk-new").value);
    const i = all(".tk-del").findIndex((b) => b.dataset.id === "b");
    await press(q('.tk-del[data-id="b"]'));
    T.check("delete: the keyboard goes to the row now in its place", act() === all(".tk-del")[Math.min(i, all(".tk-del").length - 1)] && !q('.tk-del[data-id="b"]'));

    for (const [name, p, why] of [["no answer", down, "The dashboard did not answer"], ["an HTTP 500 with an exception name", { __status: 500, body: { error: "OSError: disk full" } }, "Not saved"]]) {
      await open("tasks", TASKS()); post = p;
      f = q(".tk-new"); f.value = "Buy milk"; f.focus(); w.__click(q(".tk-add")); await settle();
      T.check(name + ": an add that was not saved says so and keeps the words", said() === why && q(".tk-new").value === "Buy milk" && !/Buy milk/.test(body().textContent), [said(), q(".tk-new").value]);
      T.check("...as an alert in the ink for errors", all('.xp-err[role="alert"]').length === 1 && /--bad-ink/.test(q(".xp-err").style.cssText || q(".xp-err").getAttribute("style")));
      await press(q('.tk-chk[data-id="a"]'));
      T.check("...a refused toggle is said under its own row, once", all(".xp-err").length === 1 && q('.tk-chk[data-id="a"]').parentNode.nextSibling === q(".xp-err"));
      post = null; await press(q('.tk-chk[data-id="a"]'));
      T.check("...and the next good save takes it away", !q(".xp-err"));
    }
    await open("tasks", TASKS()); f = q(".tk-new"); f.value = "x"; f.focus(); key(f, "Enter", { repeat: true }); await settle();
    T.check("a held Enter adds nothing", posts.length === 0, posts);
  });

  await step("Quick Links", async function () {
    const L = (n) => ({ label: n, url: "https://" + n + ".example/", domain: n + ".example" });
    await open("quicklinks", { rich: true, links: [L("a"), L("b")], suggestions: [L("maps")] });
    post = down;
    q("#ql-lb").value = "News"; q("#ql-url").value = "news.example"; await press(q("#ql-add"));
    T.check("an unsaved link is not drawn as saved", all(".vk-ql").length === 2 && said() === "The dashboard did not answer", [all(".vk-ql").length, said()]);
    T.check("...and both fields keep what was typed", q("#ql-lb").value === "News" && q("#ql-url").value === "news.example");
    await press(q('[data-del="0"]'));
    T.check("a refused remove keeps the link", all(".vk-ql").length === 2 && !!said());
    post = null; await press(q("#ql-add"));
    const sent = JSON.parse(posts[posts.length - 1].body);
    T.check("saved: the link is there, the fields are empty, the keyboard is on Add", all(".vk-ql").length === 3 && !said() && q("#ql-url").value === "" && act() === q("#ql-add") &&
      Object.keys(sent).join() === "quicklinks" && sent.quicklinks.length === 3 && Object.keys(sent.quicklinks[2]).join() === "label,url", sent);
    await press(q("button[data-sg]"));
    T.check("the last suggestion used: the keyboard goes to the field", !q("button[data-sg]") && all(".vk-ql").length === 4 && act() === q("#ql-url"));
    await press(q('[data-del="3"]'));
    T.check("the last link removed: the keyboard goes to the one before it", all(".vk-ql").length === 3 && act() === q('[data-del="2"]'));
  });

  await step("Folder access", async function () {
    await open("folders", { rich: true, available: true, folders: ["/Users/me/a", "/Users/me/b"].map((p) => ({ path: p, exists: true })), suggestions: [] });
    post = { __status: 400, body: { ok: false, error: "OSError" } };
    await press(q(".frm"));
    T.check("a refused revoke says so, and the button is a button again", said() === "Not revoked" && all(".frm").length === 2 && q(".frm").textContent === "Revoke" && !q(".frm").hasAttribute("aria-disabled") && act() === q(".frm"), [said(), q(".frm").textContent]);
    post = { __status: 400, body: { ok: false, error: "Not a folder: /Users/me/nope" } };
    q("#fadd").value = "/Users/me/nope"; await press(q("#faddb"));
    T.check("a folder that is not one: the server's sentence, the path kept", /^Not a folder/.test(q("#ferr").textContent) && q("#fadd").value === "/Users/me/nope", q("#ferr").textContent);
    post = null; await press(q(".frm"));
    T.check("revoked: the keyboard goes to the next Revoke, the typed path stays", all(".frm").length === 1 && act() === q(".frm") && q("#fadd").value === "/Users/me/nope" &&
      posts[posts.length - 1].body === '{"op":"remove","path":"/Users/me/a"}', posts[posts.length - 1]);
    await press(q(".frm"));
    T.check("the last one revoked: the keyboard goes to the field", !q(".frm") && act() === q("#fadd"));
  });

  await step("Markets", async function () {
    await open("markets", { rich: true, indices: [quote("SPY")], watchlist: [quote("AAPL"), quote("MSFT")], tickers: ["AAPL", "MSFT"], starred: [] });
    const order = () => all("[data-star]").map((b) => b.dataset.star).filter((s) => s !== "SPY").join();
    post = down; await press(q('[data-star="MSFT"]'));
    T.check("a refused star is put back and said", order() === "AAPL,MSFT" && !q('[data-star="MSFT"]').hasAttribute("data-on") && said() === "The dashboard did not answer", [order(), said()]);
    T.check("...with the keyboard still on that star", act() === q('[data-star="MSFT"]'));
    await press(q('[data-del="AAPL"]'));
    T.check("a refused remove keeps the symbol and says so", !!q('[data-del="AAPL"]') && all(".xp-err").length === 1 && !q("#mkt-q").readOnly);
    post = null; await press(q('[data-star="MSFT"]'));
    T.check("a saved star pins it and keeps the keyboard", order() === "MSFT,AAPL" && act() === q('[data-star="MSFT"]') && posts[posts.length - 1].body === '{"starred_tickers":["MSFT"]}', [order(), posts[posts.length - 1]]);
    await press(q('[data-del="MSFT"]'));
    T.check("removed: the keyboard goes to the next remove button", !q('[data-del="MSFT"]') && act() === q('[data-del="AAPL"]') &&
      posts[posts.length - 1].body === '{"tickers":["AAPL"],"starred_tickers":[]}', posts[posts.length - 1]);
  });

  await step("Morning brief", async function () {
    await open("briefing", { rich: true, available: true, raw: "", sections: [], bullets: [] });
    const b = q("#brf-gen"); post = down;
    if (!b) { T.check("Generate is offered", false, body().innerHTML.slice(0, 200)); return; }
    await press(b);
    T.check("a refresh that did not start says so and can be pressed again", said() === "The dashboard did not answer" && act() === q("#brf-gen") && !q("#brf-gen").hasAttribute("aria-disabled") && !q("#brf-gen").disabled, said());
  });

  await step("numbers, dates, icons, fields", async function () {
    T.check("a unit is picked after rounding", w.vkCap(999999500) === "1.0B" && w.vkCap(1500) === w.kfmt(1500) && w.vkCap(null) === w.kfmt(0), [w.vkCap(999999500), w.vkCap(1.234e12)]);
    const y = new Date().getFullYear();
    T.check("a day in another year names the year", /\b5$/.test(w.xpDay(new Date(y, 0, 5))) && new RegExp("5, " + (y + 1) + "$").test(w.xpDay(new Date(y + 1, 0, 5))), [w.xpDay(new Date(y, 0, 5)), w.xpDay(new Date(y + 1, 0, 5))]);
    // the figures are drawn once the sheet has a width; canvases get a pen that draws nothing
    const pen = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => ({ addColorStop() {} })) });
    const box = d.createElement("div"); d.body.appendChild(box);
    w.__run("EXPAND_RENDER").system(box, { rich: true, sys: { cpu_pct: 3, ram_pct: 40, disk_pct: 84, disk_free_gb: 1319 }, mem: {}, net: { in_gb: 1234.5, out_gb: 20 },
      disks: [{ name: "Macintosh HD", used_gb: 1676, total_gb: 1995, pct: 84 }] });
    box.querySelectorAll("canvas").forEach((c) => { c.getContext = () => pen; });
    box.__rect = { left: 0, top: 0, width: 600, height: 400 };
    w.__flushTimers(1);
    T.check("disk and network figures carry separators", /1,319 GB free/.test(box.textContent) && /1,676 \/ 1,995 GB/.test(box.textContent) && /1,234\.5 GB/.test(box.textContent), box.textContent);
    box.remove();
    await open("reminders", { rich: true, available: false, reason: "Reminders read timed out — check Automation permission." });
    T.check("a slow Reminders read can be asked again", !!q('[data-pop="retry"]') && /timed out/.test(body().textContent));
    await open("tasks", TASKS()); const f = q(".tk-new"); f.style.cssText = f.getAttribute("style") || ""; f.focus();
    const edge = computedValue(w, f, "border-color");
    T.check("a focused field's edge is the iris", !!edge && /--iris/.test(edge.value), edge && edge.value);
    for (const [id, exp, sel] of [["notes", { rich: true, text: "" }, "#nt-ta"], ["markets", { rich: true, indices: [quote("SPY")], watchlist: [], tickers: [], starred: [] }, "#mkt-q"],
      ["folders", { rich: true, available: true, folders: [], suggestions: [] }, "#fadd"], ["quicklinks", { rich: true, links: [], suggestions: [{ label: "Maps", url: "https://maps.example", domain: "maps.example" }] }, "#ql-url"]]) {
      await open(id, exp);
      T.check(id + ": its field leaves the edge to the page's rule", !/border\s*:/.test(q(sel).getAttribute("style") || ""), q(sel).getAttribute("style"));
    }
    T.check("a suggestion's plus is a 1.5 stroke", q("button[data-sg] svg").getAttribute("stroke-width") === "1.5");
    // the mini DOM has no pseudo-element boxes: the rule itself is what is checked
    const hit = (d.getElementById("xp-style") || { textContent: "" }).textContent;
    T.check("the small controls' targets are grown, not their pixels", ["#faddb", ".frm", "#ql-add", ".tk-add", "#wx-city"].every((x) => hit.split("}")[1].indexOf(x) > 0) && /inset:-5px/.test(hit), hit);
  });

  T.check("no handler threw", w.__errors.length === 0, w.__errors.map(String));
  T.done();
})().catch((e) => { console.log("FAIL threw " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
