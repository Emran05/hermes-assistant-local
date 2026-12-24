// aux_context.js — the context chip must never keep asserting a stale number.
// Evals the module in node against a hand-rolled DOM stub (the pattern the
// repo uses for expand.js / aux_quickask.js), with fetch mocked so nothing
// touches the dashboard and no model is ever started.
"use strict";
const fs = require("fs");
const path = require("path");
const REPO = process.env.HERMES_REPO ||
             path.resolve(__dirname, "..", "..", "..");
const FILE = path.join(REPO, "dashboard", "aux_context.js");
let fails = [], checks = 0;
function check(name, cond, detail) {
  checks++;
  console.log((cond ? "  ok   " : "  FAIL ") + name +
              (cond ? "" : " " + JSON.stringify(detail || "")));
  if (!cond) fails.push(name);
}

function makeEl(tag) {
  return {
    tagName: tag, id: "", className: "", title: "", _text: "",
    // as in a document: the children's words count, and setting it drops them
    get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); },
    set textContent(v) { this._text = String(v); this.children = []; },
    hidden: false, children: [], parentNode: null, style: {},
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] == null ? null : this.attrs[k]; },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    insertBefore(c) { c.parentNode = this; this.children.push(c); return c; },
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };
}

const byId = {};
// the strip over the chat (aux_agent.js), with the button the chip goes before
const strip = makeEl("div"), deepbtn = makeEl("button");
byId["agent-hero"] = strip; byId["ag-deepbtn"] = deepbtn;
strip.appendChild(deepbtn);
const doc = {
  readyState: "complete",
  head: makeEl("head"),
  documentElement: makeEl("html"),
  getElementById(id) { return byId[id] || null; },
  createElement(tag) { return makeEl(tag); },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  addEventListener() {}
};
// createElement + appendChild register ids the way a real document would
let before = null;
strip.insertBefore = function (c, ref) { if (c.id) byId[c.id] = c; c.parentNode = strip; before = ref; return c; };
doc.head.appendChild = function (c) { if (c.id) byId[c.id] = c; return c; };

global.window = global;
global.document = doc;
global.setTimeout = setTimeout;
// the REAL esc() from index.html's inline script — the stand-in that used to
// live here escaped nothing, so no check could see the shipped escaping (C84)
global.esc = require(path.join(REPO, "tools", "tests", "lib", "index_helpers.js"))
  .indexFunction("esc");

let NEXT = null;
global.fetch = async function () {
  return { json: async function () { return NEXT; } };
};

eval(fs.readFileSync(FILE, "utf8"));
const CX = global.hermesContext;

(async function () {
  console.log("\n1. a measured turn shows its numbers");
  NEXT = { ok: true, found: true, prompt_tokens: 24100, cached_tokens: 23100,
           cache_pct: 95.9, prefill_s: 1.2, window: 65536, pct_of_window: 36.8,
           requests: 2 };
  await CX.measure({ job: "j1" });
  const chip = doc.getElementById("ctx-chip");
  check("chip is visible", chip && chip.hidden === false);
  check("it is in the Agent page's strip, before the quiet buttons", chip.parentNode === strip && before === deepbtn);
  check("it reads the fresh number", /24\.1k ctx/.test(chip.textContent),
        chip.textContent);
  check("all of it, in the same words", chip.textContent === CX.chipText(NEXT) && /^24\.1k ctx · .+ cached · .+ prefill$/.test(chip.textContent), chip.textContent);
  check("the part that goes first in a narrow strip is the part after the size", chip.children.length === 1 && chip.children[0].className === "more" &&
        chip.children[0].textContent === chip.textContent.slice("24.1k ctx".length), chip.children.map((c) => c.textContent));
  check("no stale class", chip.className.indexOf("is-stale") < 0, chip.className);
  const fresh = chip.textContent;

  console.log("\n2. found:false -> 'not measured', with the server's note");
  NEXT = { ok: true, found: false, requests: 0,
           note: "no model request is logged for this turn" };
  await CX.measure({ job: "j2" });
  check("it no longer asserts the old number", chip.textContent !== fresh,
        chip.textContent);
  check("it says so", /not measured/.test(chip.textContent), chip.textContent);
  check("dimmed", chip.className.indexOf("is-stale") >= 0, chip.className);
  check("the note is the tooltip", chip.title === NEXT.note, chip.title);
  check("still visible, not silently hidden", chip.hidden === false);
  check("LAST was cleared", CX.last() === null, CX.last());

  console.log("\n3. ok:false -> the last number is marked stale, not restated");
  NEXT = { ok: true, found: true, prompt_tokens: 30000, cache_pct: 90,
           prefill_s: 2, window: 65536, pct_of_window: 45.8 };
  await CX.measure({ job: "j3" });
  const good = chip.textContent;
  check("a good measurement clears the stale state",
        chip.className.indexOf("is-stale") < 0, chip.className);
  NEXT = { ok: false, error: "could not read the log" };
  await CX.measure({ job: "j4" });
  check("text is kept but dimmed", chip.textContent === good &&
        chip.className.indexOf("is-stale") >= 0, chip.className);
  check("the tooltip says what happened",
        /could not read the log/.test(chip.title), chip.title);
  check("and still labels it as the LAST measured turn",
        /Last measured turn/.test(chip.title), chip.title);

  console.log("\n4. a dead fetch is the same story, and never throws");
  NEXT = null;
  let threw = false;
  try { await CX.measure({ job: "j5" }); } catch (e) { threw = true; }
  check("no throw", !threw);
  check("still marked stale", chip.className.indexOf("is-stale") >= 0);

  console.log("\n4b. the number belongs to one conversation");
  global.session = "chat-a";
  global.loadHistory = global.emptyState = function () {};
  global.streamJob = async function () {};
  CX.install();
  const go = (sid) => { global.session = sid; global.loadHistory(); };
  const el = () => doc.getElementById("ctx-chip");
  NEXT = { ok: true, found: true, prompt_tokens: 24100, cache_pct: 95.9, prefill_s: 1.2, window: 65536 };
  await CX.measure({ job: "a1", sess: "chat-a" });
  check("chat A's turn is measured", el().hidden === false && /^24\.1k/.test(el().textContent), el().textContent);
  go("chat-b");
  check("in chat B, with no turn of its own, the chip is gone", el().hidden === true && CX.last() === null);
  NEXT = { ok: true, found: true, prompt_tokens: 3000, window: 65536 };
  await CX.measure({ job: "a2", sess: "chat-a" });
  check("A's next turn ends behind B: B says nothing about it", el().hidden === true, el().textContent);
  go("chat-a");
  check("back in A: A's own last number", el().hidden === false && /^3\.0k ctx/.test(el().textContent), el().textContent);
  global.session = "chat-new"; global.emptyState();
  check("a new conversation starts without one", el().hidden === true);
  NEXT = { ok: false, error: "could not read the log" };
  await CX.measure({ job: "a3", sess: "chat-a" });
  go("chat-a");
  check("a later turn of A nobody could measure: the older number is not passed off as it", el().hidden === true, el().textContent);
  const seen = []; const realFetch = global.fetch; global.fetch = async function (u) { seen.push(u); return realFetch(u); };
  NEXT = { ok: true, found: true, prompt_tokens: 5000, window: 65536 };
  await global.streamJob("b1", null, "chat-b"); await new Promise((r) => setTimeout(r, 10));
  check("the hook passes the turn's own conversation on", seen.length === 1 && el().hidden === true, seen);
  global.fetch = realFetch; go("chat-b");
  check("...so its number is there when that one is opened", el().hidden === false && /^5\.0k/.test(el().textContent), el().textContent);

  console.log("\n5. nothing ever measured -> the chip stays hidden");
  byId["ctx-chip"] = null;
  const el2 = CX.markStale("measurement failed");
  check("markStale on a hidden chip shows nothing", el2 && el2.hidden === true,
        el2 && el2.hidden);

  console.log("");
  console.log("\nTESTS " + (checks - fails.length) + " passed " +
              fails.length + " failed");
  if (fails.length) { console.log("FAILED: " + fails.join(", ")); process.exit(1); }
  console.log("ALL PASS");
})();
