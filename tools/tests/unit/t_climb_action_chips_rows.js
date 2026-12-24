// Quick-action chips: ONE row at any width, and no count of the rest (owner,
// 2026-12-23). What does not fit is hidden from everyone, the keyboard and a
// screen reader included, and none of it is lost: the composer's + has every
// quick action, the hidden ones too.
//
// Runs the REAL index.html's fitActionChips() in the mini DOM with a stubbed
// flow layout (chips wrap left to right inside the box width).
"use strict";
const { bootDashboard, harness } = require("./_a11y_dom.js");
const T = harness();
const LABELS = ["Clipboard", "Plan my day", "What's new in my folders", "Find a file", "Summarize a document",
  "Draft an email", "Weekly review", "Clean-up suggestions"];
const WIDTH = { "Clipboard": 76, "Plan my day": 92, "What's new in my folders": 158, "Find a file": 75,
  "Summarize a document": 150, "Draft an email": 101, "Weekly review": 100, "Clean-up suggestions": 142 };

function flow(box, boxW) {
  box.__rect = { left: 0, top: 0, width: boxW, height: 80 };
  const lay = () => {
    let x = 0, y = 0; const pos = new Map();
    [...box.children].forEach((c) => {
      if (c.hidden) return;
      const w = WIDTH[c.textContent] || 44;
      if (x > 0 && x + w > boxW) { x = 0; y += 37; }
      pos.set(c, { left: x, top: y, width: w, height: 28 }); x += w + 6;
    });
    return pos;
  };
  [...box.children].forEach((c) => Object.defineProperty(c, "__rect", { configurable: true, get() { return lay().get(c); } }));
}
function state(box) {
  const vis = [...box.children].filter((c) => !c.hidden);
  return { tops: [...new Set(vis.map((c) => c.offsetTop))], n: vis.length, first: vis.every((c, i) => c === box.children[i]), all: box.children.length, count: [...box.children].filter((c) => /^\+\d|^Less$/.test(c.textContent)).length };
}

(async function main() {
  console.log("quick-action chip rows");
  const w = await bootDashboard({ routes: { "/api/actions": { actions: LABELS.map((l) => ({ label: l, prompt: l })) } } });
  const box = w.document.getElementById("actions");
  T.check("all eight chips are there", box.querySelectorAll(".chip").length === 8);

  const one = (s) => s.tops.length === 1 && s.first && s.all === 8 && s.count === 0;
  flow(box, 780);                       // Agent centre column
  w.fitActionChips(); let s = state(box);
  T.check("a wide row: the first ones, in one row, and nothing says how many more there are", one(s) && s.n > 3 && s.n < 8, s);
  const wideN = s.n;
  flow(box, 400);                       // the Agent page in a 738px window
  w.fitActionChips(); s = state(box);
  T.check("a narrow one: fewer, still one row", one(s) && s.n > 0 && s.n < wideN, s);

  w.document.getElementById("plusbtn").click();
  const rows = [...w.document.querySelectorAll("#plus-menu [role=menuitem]")].map((r) => r.textContent);
  T.check("every one of them is in the composer's +, those that have no room too", LABELS.every((l) => rows.includes(l)), rows);
  w.document.getElementById("plusbtn").click();

  flow(box, 780); w.fitActionChips(); s = state(box);
  T.check("wide again: they are back", one(s) && s.n === wideN, s);

  box.innerHTML = ""; ["Clipboard", "Plan my day", "Find a file"].forEach((l) => { const b = w.document.createElement("button"); b.className = "chip"; b.textContent = l; box.appendChild(b); });
  flow(box, 780); w.fitActionChips(); s = state(box);
  T.check("a set that fits one row is all there", s.tops.length === 1 && s.n === 3, s);
  T.done();
})().catch((e) => { console.log("FAIL threw " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
