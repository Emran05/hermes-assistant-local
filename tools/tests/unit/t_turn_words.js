// t_turn_words.js — what a tool looks like and what a turn is called, on the
// REAL page (index.html: STEP_SAY, stepSay, turnSum) in the mini DOM, against
// the REAL figure (aux_figure.js) and the REAL server code (hermes_rpc._Steps).
//   * every tool has the figure that is written down here, and the figure file
//     can draw it; the server's kind and the page's figure are one thing
//   * the one sentence over a reply, tool by tool: once and three times
//   * it claims nothing that was not reported, whatever is mixed (300 turns made
//     of random steps): the failed, the refused and the open ones are counted,
//     and none of them adds to what was read or edited
//   * the server's status sentences are the ones the page tells apart
//   * steps the server made from Hermes' own events, live and as they are stored
//     with the reply, are the same sentence
// How the words read in the page, live and folded: t_live_turn.js.
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const cp = require("child_process");
const { bootDashboard, harness } = require("./_a11y_dom.js");
const T = harness();
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const DASH = path.join(REPO, "dashboard");

const FIGURE = {
  searching: "web_search x_search yb_search_sticker",
  reading: "web_extract browser_navigate browser_snapshot browser_click browser_type browser_scroll browser_back browser_press browser_get_images browser_vision browser_console browser_cdp browser_dialog "
    + "vision_analyze video_analyze ha_list_entities ha_list_services ha_get_state kanban_show kanban_list feishu_doc_read feishu_drive_list_comments feishu_drive_list_comment_replies yb_query_group_info yb_query_group_members",
  running: "terminal execute_code process read_terminal close_terminal image_generate video_generate xai_video_edit xai_video_extend text_to_speech cronjob send_message ha_call_service discord discord_admin "
    + "feishu_drive_add_comment feishu_drive_reply_comment yb_send_dm yb_send_sticker",
  files: "read_file search_files project_list project_switch",
  editing: "write_file patch kanban_create kanban_complete kanban_block kanban_unblock kanban_heartbeat kanban_comment kanban_link project_create",
  screen: "computer_use sandbox_computer",
  memory: "memory session_search",
  skill: "skill_view skills_list skill_manage",
  delegating: "delegate_task",
  thinking: "clarify todo"
};
// counted as things, not as calls: [once, three different ones, the same one three times]
const THINGS = {
  web_extract: ["Read 1 page", "Read 3 pages", "Read 3 pages"], browser_navigate: ["Opened 1 page", "Opened 3 pages", "Opened 3 pages"],
  terminal: ["Ran 1 command", "Ran 3 commands", "Ran 3 commands"], read_file: ["Read 1 file", "Read 3 files", "Read 1 file"],
  write_file: ["Edited 1 file", "Edited 3 files", "Edited 1 file"], patch: ["Edited 1 file", "Edited 3 files", "Edited 1 file"], skill_view: ["Read 1 skill", "Read 3 skills", "Read 1 skill"]
};
const J = JSON.stringify;
let n = 0;
const step = (tool, detail, o) => Object.assign({ id: "s" + ++n, tool, kind: "other", label: /^mcp__/.test(tool) ? "Using linear list issues" : "Using " + tool, detail, at: n, ms: 900, state: "ended" }, tool === "web_extract" ? { count: 1 } : {}, o);
const FAILED = { state: "failed" }, HELD = { state: "blocked" }, OPEN = { unknown: true, ms: null };

(async function main() {
  const w = await bootDashboard({ aux: [], routes: {} }), f = (x) => w.__run(x);
  const SAY = f("STEP_SAY"), say = f("stepSay"), sum = f("turnSum"), line = f("stepLine");
  const win = { document: { documentElement: {} } }; win.window = win;
  vm.runInNewContext(fs.readFileSync(path.join(DASH, "aux_figure.js"), "utf8"), win);
  const draws = win.HermesFigure.states;

  console.log("tool -> figure");
  const want = {}; Object.keys(FIGURE).forEach((k) => FIGURE[k].split(" ").forEach((t) => { want[t] = k; }));
  const off = Object.keys(SAY).filter((t) => say({ tool: t }).fig !== want[t]).map((t) => t + ": " + say({ tool: t }).fig + ", not " + want[t]);
  T.check("each of the " + Object.keys(want).length + " tools has the figure written down here, and none is missing on either side", !off.length && Object.keys(want).every((t) => t in SAY), off.concat(Object.keys(want).filter((t) => !(t in SAY)).map((t) => t + ": no row")));
  T.check("...every one of them is a state the figure file draws", Object.keys(FIGURE).concat("claude", "starting", "thinking", "writing", "waiting", "stopped", "idle").every((k) => draws.includes(k)), draws);
  const kinds = f("STEP_FIGS");
  T.check("a tool the page does not know is drawn by the server's kind, and as running work without one", kinds.every((k) => draws.includes(k) && say({ tool: "new_tool", kind: k }).fig === k) && ["other", "", undefined, "toString"].every((k) => say({ tool: "new_tool", kind: k }).fig === "running"));
  T.check("asking Claude is Claude's figure, whichever tool did it", ["terminal", "execute_code", "new_tool"].every((t) => say({ tool: t, kind: "claude" }).fig === "claude"));

  console.log("the sentence, tool by tool");
  const odd = [];
  for (const t of Object.keys(SAY)) {
    const once = line(step(t, "")).all, browser = /^browser_/.test(t) && t !== "browser_navigate";
    const e = THINGS[t] || (browser ? ["Used the browser", "Used the browser", "Used the browser"] : [once, once + " 3 times", once + " 3 times"]);
    const got = [sum([step(t, "a")]), sum(["a", "b", "c"].map((d) => step(t, d))), sum(["a", "a", "a"].map((d) => step(t, d)))];
    if (got.join("|") !== e.join("|")) odd.push([t, got, e]);
  }
  T.check("once, three different ones, and the same one three times", !odd.length, odd);
  T.check("twice is a word", sum([step("web_search", "a"), step("web_search", "a")]) === "Searched the web twice");
  T.check("an edit that did not name its file is an edit, not one more file", sum([step("patch", ""), step("patch", ""), step("patch", "a.md")]) === "Made 2 edits, edited 1 file", sum([step("patch", ""), step("patch", ""), step("patch", "a.md")]));
  T.check("pages that came back, not calls: 2 calls, 5 pages", sum([step("web_extract", "a", { count: 3 }), step("web_extract", "b", { count: 2 })]) === "Read 5 pages");
  T.check("...a call that brought none is not said to have read", sum([step("web_search", "a"), step("web_extract", "b", { count: 0 })]) === "Searched the web");
  T.check("in the order the kinds came", sum([step("terminal", "a"), step("web_search", "b"), step("terminal", "c")]) === "Ran 2 commands, searched the web" && sum([step("web_search", "b"), step("terminal", "a")]) === "Searched the web, ran 1 command");
  const five = ["memory", "todo", "clarify", "process", "cronjob"].map((t) => step(t, "x"));
  T.check("five kinds are all named, a sixth starts the count of the others", (sum(five).match(/, /g) || []).length === 4 && !/other/.test(sum(five)) && / 2 other steps$/.test(sum(five.concat(step("patch", "a")))), [sum(five), sum(five.concat(step("patch", "a")))]);
  T.check("...and what changed something is among the named", /edited 1 file/.test(sum(five.concat(step("patch", "a")))));

  console.log("nothing that was not reported");
  T.check("a command or a search that failed was still one; a page, a file, a skill was not", sum([step("terminal", "a", FAILED), step("web_search", "b", FAILED), step("web_extract", "c", Object.assign({ count: 0 }, FAILED)), step("read_file", "d", FAILED), step("patch", "e", FAILED), step("skill_view", "f", FAILED), step("memory", "g", FAILED)])
    === "Ran 1 command, searched the web, 7 steps failed");
  T.check("what was not allowed did not run", sum([step("terminal", "a", HELD), step("web_search", "a", HELD)]) === "2 steps not allowed");
  T.check("what nobody saw end is not called read or edited", sum([step("read_file", "a", OPEN), step("write_file", "a", OPEN), step("web_extract", "a", Object.assign({ count: undefined }, OPEN))]) === "3 steps with no known result");
  // turns of random steps, the same ones every time
  let seed = 20261222; const rnd = (k) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % k; };
  const tools = Object.keys(SAY).concat("mcp__linear__list_issues"), wrong = [], ENDS = [{}, {}, {}, { count: 0 }, { exit: 1 }, FAILED, HELD, OPEN];
  const num = (t, re) => { const m = re.exec(t); return m ? +m[1] : 0; };
  for (let i = 0; i < 300; i++) {
    const turn = Array.from({ length: 1 + rnd(24) }, () => step(tools[rnd(i % 3 ? tools.length : 26)], ["a", "b", "c", ""][rnd(4)], ENDS[rnd(ENDS.length)])), t = sum(turn);
    const is = (k) => turn.filter((s) => s.state === k).length, bad = [];
    if (num(t, /(\d+) steps? failed/i) !== is("failed")) bad.push("failed");
    if (num(t, /(\d+) steps? not allowed/i) !== is("blocked")) bad.push("not allowed");
    if (num(t, /(\d+) steps? with no known result/i) !== turn.filter((s) => s.unknown).length) bad.push("open");
    if (!/^[A-Z\d]/.test(t) || /undefined|NaN|null|\||_|, ,|^, |, $/.test(t)) bad.push("words");
    if (/\b0 |\b1 (steps|pages|files|commands|skills|edits)\b|\b([2-9]|\d\d) (step|page|file|command|skill|edit)\b/.test(t)) bad.push("number");
    const good = turn.filter((s) => s.state === "ended" && !s.unknown);
    if (num(t, /read (\d+) files?/i) > new Set(good.filter((s) => s.tool === "read_file").map((s) => s.detail)).size + good.filter((s) => s.tool === "read_file" && !s.detail).length) bad.push("files read");
    if (num(t, /edited (\d+) files?/i) > new Set(good.filter((s) => /^(patch|write_file)$/.test(s.tool) && s.detail).map((s) => s.detail)).size) bad.push("files edited");
    if (num(t, /read (\d+) pages?/i) > good.reduce((a, s) => a + (s.tool === "web_extract" ? s.count || 0 : 0), 0)) bad.push("pages");
    if (sum(JSON.parse(JSON.stringify(turn))) !== t) bad.push("not the same after a reload");
    if (bad.length) wrong.push([bad.join(), t, turn.map((s) => s.tool + ":" + s.state)]);
  }
  T.check("300 turns: every step that did not end well is counted, and no number is above what was reported", !wrong.length, wrong.slice(0, 2));
  T.check("steps the server no longer has are said", sum([step("terminal", "a")], 3) === "Ran 1 command and 3 more" && sum([step("terminal", "a")], 0) === "Ran 1 command");

  // The status is a sentence for the owner. Which of them the page draws as a line
  // of its own, or drops once the agent has the message, it knows by their words
  console.log("the server's status sentences");
  const found = [].concat(...["hermes_rpc.py", "server.py"].map((file) => {
    const out = [], re = /job\["status"\]\s*=\s*[\s(]*"([^"]*)"(?:\s*if [^\n]*? else "([^"]*)")?/g; let m;
    const src = fs.readFileSync(path.join(DASH, file), "utf8");
    while ((m = re.exec(src))) out.push(m[1], m[2]);
    return out;
  })).filter(Boolean), kindOf = (t) => (f("TURN_NOTE").test(t) ? "a line" : f("TURN_BEFORE").test(t) ? "before the agent has it" : "the state");
  const SAID = {
    "a line": ["your answer arrived just after that ", "ignored an answer for an approval that is ", "that approval had already timed out \u2014 the ", "auto-approved \u00b7 ", "blocked by policy \u00b7 ", "an approval timed out unanswered \u2014 the "],
    "before the agent has it": ["Waiting for the model server to settle\u2026", "Waiting for the pause to finish\u2026", "Waking the model from sleep \u2014 about 30s\u2026"],
    "the state": ["waiting for the agent to finish an earlier turn", "stopping\u2026", "using ", "agent error: ", "serve backend unavailable \u2014 nothing was run"]
  };
  const told = Object.keys(SAID).reduce((a, k) => a.concat(SAID[k].map((t) => t + " = " + k)), []).sort(), now = [...new Set(found)].map((t) => t + " = " + kindOf(t)).sort();
  T.check("each is known here, and drawn as what it is", J(told) === J(now), { new: now.filter((x) => !told.includes(x)), gone: told.filter((x) => !now.includes(x)) });

  console.log("steps of the real server code");
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "hermes-turn-words-"));
  const PY = `
import json, sys
sys.path.insert(0, ${JSON.stringify(DASH)})
import hermes_rpc as r
job = {}
s = r._Steps(job)
def call(i, name, args, result, end=True):
    s.start({"tool_id": i, "name": name, "context": ""})
    if end: s.complete({"tool_id": i, "name": name, "args": args, "result": json.dumps(result), "duration_s": 1.0})
web = {"success": True, "data": {"web": [{"title": "A", "url": "https://a.example/", "description": ""}, {"title": "B", "url": "https://b.example/", "description": ""}]}}
call("1", "web_search", {"query": "q"}, web); call("2", "web_search", {"query": "r"}, web)
call("3", "terminal", {"command": "true"}, {"output": "", "exit_code": 0, "error": None}); call("4", "terminal", {"command": "false"}, {"output": "", "exit_code": 2, "error": None})
call("5", "mcp__linear__list_issues", {}, {"result": "ok"})
live = json.loads(json.dumps(job["steps"]))
call("6", "computer_use", {"action": "click"}, {}, end=False)
running = json.loads(json.dumps(job["steps"]))
s.close()
print(json.dumps({"live": live, "running": running, "over": job["steps"], "kept": r.stored_steps(job)["steps"], "known": {k: v[0] for k, v in r._STEP_TOOLS.items()}}))
`;
  const out = cp.spawnSync("python3", ["-c", PY], { encoding: "utf8", env: Object.assign({}, process.env, { HOME: home }) });
  fs.rmSync(home, { recursive: true, force: true });
  let d = null; try { d = JSON.parse(out.stdout); } catch (e) {}
  T.check("(setup) hermes_rpc made the steps", !!d, (out.stderr || "").slice(-400));
  if (d) {
    T.check("its events are a sentence", sum(d.live) === "Searched the web twice, ran 2 commands, used linear list issues, 1 step failed", sum(d.live));
    T.check("a call that runs is said to run, by both", line(d.running[5]).got === "running" && say(d.running[5]).fig === "screen");
    T.check("the turn ends: that call has no known result", sum(d.over) === "Searched the web twice, ran 2 commands, used linear list issues, used the screen, 1 step failed, 1 step with no known result", sum(d.over));
    T.check("...and what is stored with the reply is the same sentence", sum(d.kept) === sum(d.over));
    const apart = Object.keys(d.known).filter((t) => d.known[t] !== "other" && want[t] !== d.known[t]);
    T.check("the server's kind of a tool is the figure written down here", Object.keys(d.known).length > 35 && !apart.length, apart);
  }
  T.done();
})().catch((e) => { console.log("FAIL crashed: " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
