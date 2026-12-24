// Settings round 2026-12-21, the page's own cards (index.html, expand.js, and
// scan_skills() in server.py). The real page runs in the mini DOM; the skills
// payload comes from the real scan_skills() over a scratch folder.
//   * a retired skill (Hermes' .archive) is not "learned": no count and no
//     default row has it, and it gets the last chip
//   * the category chips are buttons that say which one is chosen, by name
//   * the skill rows are not keyboard stops; "Show N more" keeps the keyboard,
//     and keeps it on screen
//   * "What it remembers" does not date the card from one of its files
//   * the ranked list has one count column and one line above "Memory files";
//     headings are sentence case; "CLI"
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const { bootDashboard, computedValue, harness } = require("./_a11y_dom.js");
const T = harness();
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const copy = (o) => JSON.parse(JSON.stringify(o));
async function step(name, fn) {
  console.log(name);
  try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); }
}
const settle = async (w, n) => { for (let i = 0; i < (n || 10); i++) await w.__tick(); };

// 5 apple, 2 web3, 2 allsorts, 9 research, 1 graphify = 19 learned; 11 retired
// (one of them from a nested .archive); a quarantined download is no skill at all
const GEN = `
import ast, json, os, sys, tempfile, shutil
repo, SK = sys.argv[1], tempfile.mkdtemp(prefix="hermes-skills-")
def put(rel):
    d = os.path.join(SK, *rel.split("/")); os.makedirs(d)
    with open(os.path.join(d, "SKILL.md"), "w") as f:
        f.write("---\\nname: %s\\ndescription: d\\n---\\n" % os.path.basename(d))
for cat, n in (("apple", 5), ("web3", 2), ("allsorts", 2), ("research", 9)):
    for i in range(n): put("%s/%s-%d" % (cat, cat, i))
put("graphify")
for i in range(10): put(".archive/old-%d" % i)
put("apple/.archive/old-nested")
put(".hub/quarantine/unchecked")
ns = {"os": os, "SKILLS_DIR": SK}
tree = ast.parse(open(os.path.join(repo, "dashboard", "server.py"), encoding="utf-8").read())
keep = [n for n in tree.body
        if isinstance(n, ast.FunctionDef) and n.name in ("_skill_meta", "scan_skills")
        or isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") == "SKILL_ARCHIVE"]
exec(compile(ast.Module(body=keep, type_ignores=[]), "server.py", "exec"), ns)
out = ns["scan_skills"]()
shutil.rmtree(SK, True)
sys.stdout.write(json.dumps(out))
`;
function scan() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hermes-setpage-")), script = path.join(dir, "gen.py");
  fs.writeFileSync(script, GEN);
  const r = cp.spawnSync("python3", [script, REPO], { encoding: "utf8", timeout: 60000 });
  fs.rmSync(dir, { recursive: true, force: true });
  if (r.status !== 0) throw new Error("scan_skills failed: " + (r.stderr || "").slice(-800));
  return JSON.parse(r.stdout);
}
const caps = (skills) => ({
  skills: skills, failed: [], memory: { facts: ["Likes tea"], count: 1, updated: 1700000000 },
  insights: { sessions: 12, messages: 40, tool_calls: 7, input_tokens: 900, output_tokens: 80, by_day: [], first_seen: 1783000000,
    platforms: [{ name: "cli", sessions: 9 }, { name: "telegram", sessions: 3 }] }
});

(async function main() {
  const SK = scan();
  let answer = caps(SK);
  const w = await bootDashboard({
    aux: ["expand.js"], before: (x) => { delete x.toast; },
    routes: {
      "/api/capabilities": () => copy(answer),
      "/api/mind_extra": { skill_usage: [{ name: "a", count: 12480 }, { name: "b", count: 1700 }, { name: "c", count: 1 }],
        model_mix: [{ name: "Q", sessions: 1412 }], memory_files: [{ name: "GOALS.md", size: 147, mtime: 1783310209 }], tokens_by_day: [] },
      "/api/hub": { order: ["agent_pulse"], model_online: true, widgets: { agent_pulse: { meta: { title: "Agent Pulse", size: "card", cat: "life", icon: "spark" }, data: { events: [{ source: "cli", msgs: 2, tools: 1 }] } } } },
      "/api/expand": { rich: true, available: true, today: {}, totals: {}, platforms: [{ name: "cli", sessions: 9 }, { name: "telegram", sessions: 3 }], top_tools: [], sessions: [{ source: "cli", msgs: 1, tools: 1, tokens: 1 }] }
    }
  });
  const d = w.document, $ = (id) => d.getElementById(id), t = (id) => $(id).textContent.trim();
  const load = async () => { await w.__run("loadCapabilities()"); await settle(w); };
  const chips = () => [...$("skill-cats").querySelectorAll(".catchip")];
  const chip = (name) => chips().find((c) => c.textContent.replace(/\s*\d+$/, "") === name);
  const lit = () => chips().filter((c) => c.classList.contains("on")).map((c) => c.textContent.replace(/\s*\d+$/, ""));
  const rows = () => [...$("skill-list").querySelectorAll(".skill")];
  const cats = () => [...new Set([...$("skill-list").querySelectorAll(".skill .cat")].map((e) => e.textContent))];
  w.__run("setView('mind')"); await load();

  await step("retired skills are not learned", async () => {
    T.check("the payload keeps them, counted in a field of their own", SK.total === 30 && SK.archived === 11 && SK.items.filter((s) => s.category === ".archive").length === 11, [SK.total, SK.archived]);
    T.check("a download still in Hermes' quarantine is not a skill", !SK.items.some((s) => s.slug === "unchecked"));
    T.check("Overview's Skills figure and the card's count leave them out", t("g-skills") === "19" && t("skill-count") === "19 learned", [t("g-skills"), t("skill-count")]);
    T.check("the last chip is 'archived 11', and the folder's name is on no chip", chips().slice(-1)[0].textContent === "archived 11" && !/\.archive/.test(t("skill-cats")), t("skill-cats"));
    w.__run("skillShown=999;renderSkills()");
    T.check("the default list has every learned skill and no retired one", rows().length === 19 && !cats().some((c) => /archive/.test(c)), [rows().length, cats()]);
    w.__click(chip("archived")); w.__run("skillShown=999;renderSkills()");
    T.check("its own chip lists the retired ones, called archived", rows().length === 11 && cats().join() === "archived", [rows().length, cats()]);
    const older = copy(SK); delete older.archived; answer = caps(older); await load();
    T.check("a payload without the field is counted the same", t("g-skills") === "19" && t("skill-count") === "19 learned" && /archived 11$/.test(t("skill-cats")), [t("g-skills"), t("skill-cats")]);
    answer = caps({ total: 2, archived: 0, categories: [{ name: "apple", count: 2 }], items: SK.items.filter((s) => s.category === "apple").slice(0, 2) }); await load();
    T.check("none retired: no such chip, and the list does not stay on a category that is gone", !/archived/.test(t("skill-cats")) && lit().join() === "all" && rows().length === 2, [t("skill-cats"), lit(), rows().length]);
    answer = caps(SK); await load();
  });

  await step("the category chips", async () => {
    const all = chips();
    T.check("each is a button to assistive tech, and a keyboard stop", all.every((c) => c.getAttribute("role") === "button" && c.tabIndex === 0));
    T.check("the name and the count are two words", chip("apple").textContent === "apple 5", chip("apple").textContent);
    const pressed = () => all.filter((c) => c.getAttribute("aria-pressed") === "true").map((c) => c.textContent.replace(/\s*\d+$/, ""));
    T.check("exactly one says it is chosen: all", pressed().join() === "all" && all.every((c) => /^(true|false)$/.test(c.getAttribute("aria-pressed"))), pressed());
    for (const name of ["web3", "allsorts", "all"]) {
      const c = chip(name); c.focus(); w.__key(c, "Enter");
      T.check(name + ": that chip alone is marked, in the look and to assistive tech", lit().join() === name && pressed().join() === name, [lit(), pressed()]);
    }
    w.__run("skillShown=16;renderSkills()");
    w.__key(chip("all"), "Enter", { repeat: true });
    T.check("a held Enter does not pick again and again", rows().length === 16, rows().length);
  });

  await step("the skill rows and Show more", async () => {
    w.__run("renderSkills(true)");
    T.check("a row that does nothing is not a keyboard stop", rows().length === 8 && rows().every((r) => !r.hasAttribute("tabindex")), rows()[0].outerHTML.slice(0, 60));
    const more = () => $("skill-list").querySelector(".showmore");
    const press = () => { const b = more(); b.focus(); b.click(); };       // Enter on a focused button is a click
    // refocus() focuses with preventScroll, so staying on screen is a call of its own
    let P = more(); while (!Object.prototype.hasOwnProperty.call(P, "scrollIntoView")) P = Object.getPrototypeOf(P);
    const real = P.scrollIntoView; let seen = [];
    P.scrollIntoView = function (o) { seen.push([this, d.activeElement === this, (o || {}).block]); return real.call(this, o); };
    const shown = (el) => seen.length === 1 && seen[0][0] === el && seen[0][1] && seen[0][2] === "nearest";
    try {
      press();
      T.check("Show 8 more: the keyboard is on the new button", rows().length === 16 && !!more() && d.activeElement === more(), d.activeElement.tagName);
      T.check("...which moved down by eight rows, so it is scrolled back on screen, by the least needed", shown(more()), seen.map((x) => [x[0].className, x[1], x[2]]));
      T.check("...with room for its focus ring at the window's edge", parseFloat((computedValue(w, more(), "scroll-margin-bottom") || {}).value) >= 4, computedValue(w, more(), "scroll-margin-bottom"));
      seen = []; w.__run("renderSkills(true)"); more().focus(); w.__click(more());
      T.check("...but a pointer's press leaves the page where it is, though the button had the focus", rows().length === 16 && d.activeElement === more() && !seen.length, [rows().length, d.activeElement.className, seen.length]);
      seen = []; press();
      T.check("with nothing left, the first row that was added is the one on screen", shown(rows()[16]), seen.map((x) => [x[0].className, x[1], x[2]]));
    } finally { P.scrollIntoView = real; }
    T.check("...and with nothing left, on the first row that was added", rows().length === 19 && !more() && d.activeElement === rows()[16], d.activeElement.tagName + "." + d.activeElement.className);
    T.check("...which is no Tab stop either", rows().every((r) => !(r.tabIndex >= 0)));
    w.__run("renderSkills(true)"); chip("all").focus(); more().dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    T.check("a click that did not take the focus does not move it", rows().length === 16 && d.activeElement === chip("all"), d.activeElement.className);
  });

  await step("What it remembers", async () => {
    const h = d.querySelector("#mind-base-memory h2").textContent.trim();
    T.check("the heading gives no time: it was one file's, and stale after a save", h === "What it remembers", h);
  });

  await step("Insights", async () => {
    await w.mindExtras(); await settle(w);
    const head = (id) => $(id).querySelector("h2").textContent.replace(/\s+/g, " ").trim();
    T.check("sentence case: Skills in action, Model mix", /^Skills in action\b/.test(head("mind-extra-skills")) && /^Model mix\b/.test(head("mind-extra-models")), [head("mind-extra-skills"), head("mind-extra-models")]);
    const words = (id) => $(id).textContent.replace(/\s+/g, " ");
    T.check("large counts have separators, as on every other card", /14,181 invocations/.test(words("mind-extra-skills")) && /12,480/.test(words("mind-extra-skills")) &&
      $("mind-extra-models").querySelector(".mx-ctr").textContent === "1,412" && $("mind-extra-models").querySelector(".mx-mrow .mx-n").textContent === "1,412", [words("mind-extra-skills").slice(0, 90), words("mind-extra-models")]);
    const flex = (sel) => (computedValue(w, d.querySelector(sel), "flex") || {}).value;
    T.check("the ranked list has one count column, so the bars end together", $("mind-extra-skills").querySelectorAll(".mx-row .mx-n").length === 3 && flex("#mind-extra-skills .mx-row .mx-n") === "0 0 56px", flex("#mind-extra-skills .mx-row .mx-n"));
    // a hairline between two rows, none under the last: the sub-heading draws the next one
    const line = (e, side) => { const v = (computedValue(w, e, "border-" + side) || {}).value; return !!v && !/^0/.test(v); };
    const mx = [...$("mind-extra-skills").querySelectorAll(".mx-row")], sub = $("mind-extra-skills").querySelector(".mx-sub");
    T.check("the ranked rows are split by one line each", mx.map((r) => +line(r, "top") + +line(r, "bottom")).join() === "0,1,1", mx.map((r) => [line(r, "top"), line(r, "bottom")]));
    T.check("...and one line, not two, stands above Memory files", mx[2].nextElementSibling === sub && sub.textContent === "Memory files" && line(sub, "top") && !line(mx[2], "bottom"), [line(mx[2], "bottom"), line(sub, "top")]);
    T.check("...and the Model mix legend keeps its own", flex("#mind-extra-models .mx-mrow .mx-n") !== "0 0 56px");
    const names = [...$("plat-list").querySelectorAll(".nm")].map((e) => e.textContent);
    T.check("Activity says CLI; a word is left to the styles", names.join() === "CLI,telegram", names);
  });

  await step("CLI on the Hub's Agent Pulse and in its pop-out", async () => {
    await w.__run("renderHub()"); await settle(w);
    T.check("the tile", d.querySelector('#wgrid .w[data-id="agent_pulse"] .pf').textContent === "CLI");
    await w.openPop("agent_pulse"); await settle(w);
    const said = [...d.querySelectorAll("#wpop-sheet .w-body span")].map((e) => e.textContent).filter((x) => /^(cli|telegram)$/i.test(x));
    T.check("the pop-out's platforms and sessions", said.join() === "CLI,Telegram,CLI", said);
  });

  T.check("no page errors", w.__errors.length === 0, w.__errors.map(String).slice(0, 3));
  T.done();
})();
