// Re-audit 2026-12-21, the last round for index.html and expand.js. The real
// page and the real pop-out renderers run in the mini DOM against a fake API.
//   * a part of /api/capabilities the server could not read is never a count of 0
//   * Markets: a refused star or remove is said under its own row
//   * a pop-out whose details failed shows every row the tile has
//   * Weather with no city set: one way in, and a good save opens it again
//   * Quick Links: a 21st link is refused, not drawn and lost
//   * a coin with no price is not "$null" in what is sent to the assistant
"use strict";
const { bootDashboard, harness } = require("./_a11y_dom.js");
const T = harness();
const copy = (o) => JSON.parse(JSON.stringify(o));
const E500 = { __status: 500, body: { error: "internal error" } };
const range = (n) => Array.from({ length: n }, (_, i) => i);
async function step(name, fn) {
  console.log(name);
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}
function hub(data) {
  const widgets = {};
  Object.keys(data).forEach((id) => { widgets[id] = { meta: { title: id, size: "card", cat: "life", icon: "spark" }, data: data[id] }; });
  return copy({ order: Object.keys(data), model_online: true, widgets });
}
const boot = (routes, aux) => bootDashboard({ routes, aux: aux || [], before: (w) => { delete w.toast; } });
const settle = async (w, n) => { for (let i = 0; i < (n || 8); i++) await w.__tick(); };

const GOOD = {
  skills: { total: 3, categories: [{ name: "apple", count: 3 }], items: [{ name: "notes", category: "apple", desc: "d" }] },
  memory: { facts: ["Likes tea"], count: 1, updated: 1 },
  insights: { sessions: 12, messages: 40, tool_calls: 7, input_tokens: 900, output_tokens: 80, platforms: [{ name: "cli", sessions: 12 }], by_day: [], first_seen: 1783000000 }
};
const ZERO = {
  skills: { total: 0, categories: [], items: [] }, memory: { facts: [], count: 0, updated: null },
  insights: { sessions: 0, messages: 0, tool_calls: 0, input_tokens: 0, output_tokens: 0, platforms: [], by_day: [], first_seen: null }
};
function caps() {                       // caps("skills") = that part could not be read
  const c = copy(GOOD), failed = [].slice.call(arguments);
  failed.forEach((p) => { c[p] = copy(ZERO[p]); }); c.failed = failed; return c;
}

(async function main() {
  await step("Settings: a part that could not be read", async () => {
    let answer = caps("skills", "memory", "insights");
    const w = await boot({ "/api/capabilities": () => answer }), d = w.document;
    const t = (id) => d.getElementById(id).textContent.trim();
    const load = async () => { await w.__run("loadCapabilities()"); await settle(w); };
    const FIG = ["g-skills", "g-mem", "g-sessions", "g-tools", "a-msgs", "a-in", "a-out"];
    w.__run("setView('mind')"); await load();
    T.check("every figure is a dash, none a 0", FIG.every((i) => t(i) === "–"), FIG.map(t));
    T.check("Overview says what could not be loaded, with Retry", /^Could not load learned skills, what it remembers and activity/.test(t("mind-line")) && !!d.querySelector("#mind-line .mx-retry"), t("mind-line"));
    for (const [id, noun] of [["skill-list", "learned skills"], ["plat-list", "activity"], ["mem-list", "what it remembers"]])
      T.check(id + ": the failure and Retry, not an empty state", t(id) === "Could not load " + noun + "Retry" && !!d.querySelector("#" + id + " .mx-retry"), t(id));
    T.check("no '0 learned' and no 'all 0' chip", t("skill-count") === "" && t("skill-cats") === "", [t("skill-count"), t("skill-cats")]);

    answer = E500;
    let b = d.querySelector("#plat-list .mx-retry"); b.focus(); b.click();
    T.check("the Retry pressed keeps the keyboard while it asks", d.activeElement === b && b.getAttribute("aria-disabled") === "true");
    await settle(w);
    b = d.querySelector("#plat-list .mx-retry");
    T.check("no answer at all: Retry can be pressed again", !!b && b.textContent === "Retry" && b.getAttribute("aria-disabled") !== "true" && d.activeElement === b, b && b.outerHTML);
    answer = caps(); b.click(); await settle(w);
    T.check("answered: the figures and lists are there and no failure is left", t("g-skills") === "3" && t("g-sessions") === "12" && t("skill-count") === "3 learned" &&
      /CLI/.test(t("plat-list")) && /Likes tea/.test(t("mem-list")) && !d.querySelector("#view-mind .mx-fail") && /^Learning on this Mac since/.test(t("mind-line")), [t("g-skills"), t("mind-line"), t("plat-list")]);

    answer = caps("insights"); await load();
    T.check("one part failed: only that part says so", t("g-skills") === "3" && t("g-mem") === "1" && t("g-sessions") === "–" && t("g-tools") === "–" &&
      t("skill-count") === "3 learned" && /^Could not load activity/.test(t("mind-line")) && /^Could not load activity/.test(t("plat-list")) && /Likes tea/.test(t("mem-list")), [t("g-skills"), t("g-sessions"), t("mind-line")]);
    answer = copy(ZERO); await load();         // a new install, or a server without the field
    T.check("no `failed`: a real 0 is still a 0", t("g-skills") === "0" && t("g-sessions") === "0" && t("skill-count") === "0 learned" && /No sessions recorded yet/.test(t("plat-list")), [t("g-skills"), t("plat-list")]);
  });

  await step("Markets: a refused star or remove", async () => {
    const SYM = range(20).map((i) => "S" + (i < 10 ? "0" : "") + i);
    const quote = (s) => ({ symbol: s, name: s + " Inc.", price: 10, prev: 9, chg: 1, pct: 1, spark: [1, 2], removable: true, starred: false });
    const list = SYM.map(quote); list[17] = { symbol: "S17", error: "no data", removable: true };
    const w = await boot({ "/api/expand": () => copy({ rich: true, indices: [quote("SPY")], watchlist: list, tickers: SYM, starred: [] }), "/api/settings": E500 }, ["expand.js"]);
    const d = w.document, body = () => d.querySelector("#wpop-sheet .w-body"), q = (s) => body().querySelector(s);
    const errs = () => body().querySelectorAll(".xp-err");
    const above = () => { const e = errs()[0], p = e && e.previousElementSibling; return p ? ((p.querySelector(".mkt-sym") || {}).textContent || p.className) : null; };
    await w.openPop("markets"); await settle(w);
    for (const [name, sel, sym] of [["star", '[data-star="S15"]', "S15"], ["remove", '[data-del="S16"]', "S16"], ["remove of a symbol with no quote", '[data-del="S17"]', "S17"], ["star on the last row", '[data-star="S19"]', "S19"]]) {
      q(sel).focus(); q(sel).click(); await settle(w);
      T.check(name + ": the reason is directly after that row, once, as an alert", errs().length === 1 && above() === sym && errs()[0].getAttribute("role") === "alert" && errs()[0].textContent === "Not saved", [errs().length, above()]);
      T.check("...and the row is where it was, with the keyboard on it", d.activeElement === q(sel) && body().querySelectorAll(".mkt-row").length === 20 && !q("[data-on]"));
    }
    w.__routes["/api/markets/search"] = { q: "NEW", results: [{ symbol: "NEW", name: "New", exch: "N", type: "EQUITY" }] };
    const f = q("#mkt-q"); f.value = "NEW"; f.dispatchEvent(new w.Event("input", { bubbles: true }));
    w.__flushTimers(); await settle(w);
    f.focus(); w.__key(f, "Enter"); await settle(w);
    T.check("a refused Add symbol is said under the field's heading", errs().length === 1 && /mkt-wh/.test(errs()[0].previousElementSibling.className), above());
  });

  await step("a pop-out whose details failed", async () => {
    const w = await boot({
      "/api/hub": hub({
        reminders: { available: true, items: range(14).map((i) => "Reminder " + i) },
        quicklinks: { links: range(20).map((i) => ({ label: "L" + i, url: "https://l" + i + ".example/" })) },
        messages: { available: false, grant: true, reason: "Full Disk Access" }
      }), "/api/expand": E500
    }, ["aux_messages.js"]);
    const d = w.document, body = () => d.querySelector("#wpop-sheet .w-body");
    await w.__run("renderHub()"); await settle(w);
    T.check("the Hub tile still holds 8 rows and +6 more", d.querySelectorAll('#wgrid .w[data-id="reminders"] .ev').length === 8 && /\+6 more/.test(d.querySelector('#wgrid .w[data-id="reminders"]').textContent));
    for (const [id, row, n] of [["reminders", ".ev", 14], ["quicklinks", ".linktile", 20]]) {
      await w.openPop(id); await settle(w);
      T.check(id + ": every row, no '+N more'", body().querySelectorAll(row).length === n && !body().querySelector(".w-more"), body().querySelectorAll(row).length);
      T.check("...under one failure line with Retry", body().firstElementChild.className === "popfail" && body().querySelectorAll(".popfail").length === 1 && !!body().querySelector('[data-pop="retry"]') && !body().querySelector(".popload"));
    }
    await w.openPop("messages"); await settle(w);
    T.check("Message Center does not send the owner to the widget they are in", /Full Disk Access needed/.test(body().textContent) && !/Open this widget/.test(body().textContent), body().textContent);
    T.check("...while its Hub tile still does", /Open this widget/.test(d.querySelector('#wgrid .w[data-id="messages"]').textContent));
  });

  await step("the Scratchpad: unsaved text outlives a failed pop-out", async () => {
    const w = await boot({ "/api/hub": hub({ notes: { text: "hello", rev: 3 } }), "/api/expand": E500, "/api/notes": E500 });
    const d = w.document, tile = () => d.querySelector('#wgrid .w[data-id="notes"] .notespad'), pop = () => d.querySelector("#wpop-sheet .notespad");
    const type = async (el, t) => { el.value = t; el.dispatchEvent(new w.Event("input", { bubbles: true })); el.dispatchEvent(new w.Event("blur")); await settle(w); };
    await w.__run("renderHub()"); await settle(w);
    await type(tile(), "tile words"); await w.openPop("notes"); await settle(w);
    const ro = () => d.querySelector("#wpop-sheet .notes-ro");
    T.check("the pop-out shows the tile's unsaved text under the failure line, and no second editor", !!ro() && ro().textContent === "tile words" && !pop() && !!d.querySelector("#wpop-sheet .popfail"), ro() && ro().textContent);
    w.closePop(); await settle(w); await w.__run("renderHub()"); await settle(w);
    T.check("...the tile still has it after Close and a redraw", tile().value === "tile words", tile().value);
    const sent = []; w.__routes["/api/notes"] = (u, o) => { sent.push(JSON.parse(o.body)); return { ok: true, rev: 4 }; };
    await type(tile(), "tile words, more");
    T.check("...and what is typed there next is what is saved", sent.length === 1 && sent[0].text === "tile words, more" && sent[0].base_rev === 3, sent);
  });

  await step("Weather with no city set", async () => {
    const NOCITY = { error: "Set a city in the Weather widget first." };
    const WX = { rich: true, city: "Paris", current: { temp: 61, desc: "Clear", feels: 60, humidity: 1, wind: 1, wind_dir: "N", uv: 0, pressure: 1, cloud: 0, precip: 0, code: 0, is_day: true }, hours: [], days: [] };
    let exp = NOCITY, save = { ok: true }; const posts = [];
    const w = await boot({ "/api/hub": hub({ weather: { configured: false } }), "/api/expand": () => copy(exp), "/api/settings": (u, o) => { if (o && o.method === "POST") posts.push(o.body); return save; } });
    const d = w.document, body = () => d.querySelector("#wpop-sheet .w-body"), all = (s) => body().querySelectorAll(s);
    await w.__run("renderHub()"); await w.openPop("weather"); await settle(w);
    T.check("one way in: Change city, no field beside it", all(".wcity").length === 0 && all('[data-pop="city"]').length === 1, body().textContent);
    all('[data-pop="city"]')[0].click(); all('[data-pop="city"]')[0].click(); await settle(w);
    T.check("...one field, however often it is pressed", all(".wcity").length === 1);
    save = E500; all(".wcity")[0].value = "Paris"; w.__key(all(".wcity")[0], "Enter"); await settle(w);
    T.check("a refused save keeps the city typed and says so", all(".wcity").length === 1 && all(".wcity")[0].value === "Paris" && all(".cityin-err").length === 1);
    save = { ok: true }; exp = WX; w.__key(all(".wcity")[0], "Enter"); await settle(w, 12);
    T.check("a good save opens the pop-out again with the weather", /61°/.test(body().textContent) && all(".wcity").length === 0 && !body().querySelector(".popfail"), body().textContent.slice(0, 80));

    exp = E500; await w.openPop("weather"); await settle(w);
    T.check("the read itself failed: Retry, and the one field", all(".wcity").length === 1 && !!body().querySelector('[data-pop="retry"]') && !body().querySelector('[data-pop="city"]'), body().textContent);
    posts.length = 0; exp = WX; all(".wcity")[0].value = "Paris"; w.__key(all(".wcity")[0], "Enter"); await settle(w, 12);
    T.check("...which saves once and opens the pop-out again", posts.length === 1 && /61°/.test(body().textContent) && all(".wcity").length === 0, [posts, body().textContent.slice(0, 60)]);
  });

  await step("Quick Links: the 21st", async () => {
    const posts = [], L = (n) => ({ label: n, url: "https://" + n + ".example/", domain: n + ".example" });
    const w = await boot({ "/api/expand": () => ({ rich: true, links: range(20).map((i) => L("l" + i)), suggestions: [L("maps")] }), "/api/settings": (u, o) => { if (o && o.method === "POST") posts.push(JSON.parse(o.body).quicklinks.length); return { ok: true }; } }, ["expand.js"]);
    const d = w.document, body = () => d.querySelector("#wpop-sheet .w-body"), q = (s) => body().querySelector(s), n = () => body().querySelectorAll(".vk-ql").length;
    const said = () => (q(".xp-err") || { textContent: "" }).textContent;
    await w.openPop("quicklinks"); await settle(w);
    q("#ql-lb").value = "Extra"; q("#ql-url").value = "extra.example"; q("#ql-add").click(); await settle(w);
    T.check("refused in a sentence, nothing sent or drawn, the words kept", said() === "Quick Links holds 20 links. Remove one first." && posts.length === 0 && n() === 20 && q("#ql-lb").value === "Extra" && q("#ql-url").value === "extra.example", [said(), posts, n()]);
    q("button[data-sg]").click(); await settle(w);
    T.check("a suggestion is refused the same way", body().querySelectorAll(".xp-err").length === 1 && posts.length === 0 && n() === 20);
    q("button[data-del]").click(); await settle(w);
    T.check("a remove still goes through and takes the sentence away", posts.join() === "19" && n() === 19 && !q(".xp-err"));
    q("#ql-add").click(); await settle(w);
    T.check("...and then the link typed before can be added", posts.join() === "19,20" && n() === 20 && /Extra/.test(body().textContent), posts);
  });

  await step("a held key is one press", async () => {
    const w = await boot({}), d = w.document, b = d.body.appendChild(d.createElement("button")), i = d.body.appendChild(d.createElement("input")), a = d.body.appendChild(d.createElement("a"));
    a.setAttribute("href", "#");
    const hit = (el, key, repeat) => w.__key(el, key, { repeat }).defaultPrevented;
    T.check("the first Enter or Space on a button goes through", !hit(b, "Enter", false) && !hit(b, " ", false));
    T.check("...a repeat does not, on a button or a link", hit(b, "Enter", true) && hit(b, " ", true) && hit(a, "Enter", true));
    T.check("...typing and other keys still repeat", !hit(i, " ", true) && !hit(i, "Enter", true) && !hit(b, "ArrowDown", true));
  });

  await step("what is sent to the assistant about Crypto", async () => {
    const w = await boot({});
    w.__c = { coins: [{ id: "bitcoin", price: 98000, pct: 1.2 }, { id: "bitcion", price: null, pct: null }, { id: "free", price: 0, pct: 0 }] };
    const g = w.__run("widgetGist('crypto',__c)");
    T.check("a coin with no price says so, never $null", g === "bitcoin $98000 (+1.20%), bitcion (no price), free $0 (0.00%)", g);
  });
  T.done();
})();
