// t_text_flow.js — a reply on its way in (aux_flow.js, hermesMd.draft, and
// index.html streamJob around them), on the REAL page in the mini DOM; no
// dashboard, no model, no real clock.
//   * no raw sign (**, |, a half link, ```) is on the page at any length of the
//     reply, and draft() leaves a finished text alone
//   * and none that is part of the text is missing: *.log, _headers, a[0],
//     [0, 1), **kwargs, |x| are read as they are written, all the time
//   * what settled() calls done is drawn the same whatever comes after it
//   * words come in evenly, whole words, in order, never 450 ms late (in a
//     table with long cells, a long address or behind a lone sign too), and the
//     speed is the reply's own
//   * what is read keeps its text node; the end is exactly renderMd(reply)
//   * the buffer is out at once: at the end, a step, an approval, Stop, reduced
//     motion, a hidden page, a page that gets no frames
//   * a reply that was there already, or comes whole, is not played
//   * no frame is asked for while there is nothing to do; markup stays text
//   * in the chat and in Quick Ask the end is followed through a hidden page,
//     reduced motion and a big lump; who goes up, by one pixel, is let go, and
//     nothing is written to a scroll that is under way
// The look, the glide and the selection are measured in a real engine.
"use strict";
const fs = require("fs"), path = require("path");
const { bootDashboard, createWindow, harness } = require("./_a11y_dom.js");
const T = harness(), REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const file = (f) => fs.readFileSync(path.join(REPO, "dashboard", f), "utf8"), md = require(path.join(REPO, "dashboard", "aux_md.js"));

const RICH = `A young finch learns **its own** song, *slowly*, in about \`90\` days.

## What happens when

- **From day 25** it listens and stores what it hears.
- By day 90 the song is \`fixed\`, ~~never~~ hardly ever changed.

| Age in days | What the *bird* does | How close |
|---|:--|--:|
| 25 to 35 | Listens to **the adult** | 0 % |
| 90 and more | Sings \\| repeats | 100 % |

You can read more in the [article on learning](https://example.org/a_b_(c)), which compares finches.

\`\`\`python
def practise(song, days):
    return song ** 2   # | not a table

\`\`\`

1. Listen first.
2. Compare it.

> The song is learned, the wish is not.

---

A last snake_case word, 2 * 3 = 6.`;

// the few parts of the DOM aux_flow.js needs and the mini DOM does not have
function fill(w) {
  const d = w.document, E = d.createElement("i"), Txt = Object.getPrototypeOf(d.createTextNode("")), Node = Object.getPrototypeOf(Txt);
  Txt.replaceData = function (at, n, s) { this.data = this.data.slice(0, at) + s + this.data.slice(at + n); };
  Object.defineProperty(Txt, "length", { configurable: true, get() { return this.data.length; } });
  Node.isEqualNode = function (o) { return this.nodeType === o.nodeType && (this.nodeType === 3 ? this.data === o.data : this.outerHTML === o.outerHTML); };
  const make = d.createElement;
  d.createElement = function (n) { const e = make.call(d, n);
    if (n === "template") Object.defineProperty(e, "content", { get() { const f = d.createDocumentFragment(); while (e.firstChild) f.appendChild(e.firstChild); return f; } });
    return e; };
  void E;
}
async function boot(o) {
  o = o || {};
  const st = { now: 1e6, poll: {}, live: true, asked: 0 };
  const w = await bootDashboard({ routes: {
    "/api/chat/poll": () => { st.asked++; return Object.assign({ ok: true, state: "running", text: "", status: "", approval: null, done: false, reply: "", deep: null, submitted: true, steps: [], coming: null, elapsed: 0 }, st.poll); },
    "/api/chat/approve": { ok: true }, "/api/chat/stop": { ok: true }
  }, before: (w) => {
    delete w.toast; fill(w); w.performance.now = () => st.now;
    w.__run(file("aux_md.js"), "aux_md.js"); w.__run(file("aux_flow.js"), "aux_flow.js");
  } });
  await w.__tick(); w.__run("setView('agent')"); await w.__tick();
  w.HermesAnim = Object.assign({}, w.__run("ANIM_NULL"), { live: () => st.live });
  const m = w.document.getElementById("msgs");
  const take = (ms) => { const due = w.__timers.filter((t) => ms.includes(t.ms)); due.forEach((t) => w.__timers.splice(w.__timers.indexOf(t), 1)); return due; };
  const c = { w, m, st,
    text: () => { const b = m.querySelectorAll(".bubble.bot .md"); return b.length ? b[b.length - 1].textContent : ""; },
    md: () => { const b = m.querySelectorAll(".bubble.bot .md"); return b[b.length - 1]; },
    frame: () => { st.now += 16; take([16]).forEach((t) => t.fn.apply(null, t.args)); },
    frames: () => w.__timers.filter((t) => t.ms === 16).length,
    wait: () => { const t = w.__timers.find((t) => t.ms === 700 || t.ms === 220); return t ? t.ms : null; },
    poll: async (p) => { st.poll = p; take([700, 220]).forEach((t) => t.fn.apply(null, t.args)); await w.__tick(); },
    start: async (p) => { st.poll = p; w.__run("session='chat-a'"); c.turn = w.__run("streamJob('J1',null,'chat-a')"); await w.__tick(); } };
  return c;
}
const plain = (t) => { const e = md.render(t); return e.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&"); };
async function scenario(name, fn) { console.log(name); try { await fn(); } catch (e) { T.check(name + " (ran without throwing)", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); } }

const squash = (s) => s.replace(/\s+/g, ""), LONE = {
  star: "You can delete *.log files in that folder, they are only old build output.", under: "The build fails because _headers is missing from the folder, so it stops.",
  room: "The room is 5 *10 m, and the door is wide enough for both of them.", arr: "Use arr[0 to read the first one, then go on to the next one there.",
  half: "The interval [0, 1) is half open, so it holds zero but not one, and that is all.", list: "The list is [1, 2, 3] and the next one is a[0], as you can see.",
  kw: "Pass **kwargs on to the next one, and do not read it there, or it is gone.", size: "|x| is the size of x, whatever its sign may be, and |y| is that of y.",
  tick: "The ` sign is a backtick, and it starts a code word in Markdown text.", less: "If a < b then <t is smaller, and so on, for as long as you like." };
// what a page that waits shows of it, and the words of any draft
const held = (known, n) => { n = n === undefined ? known.length : n; const h = md.hold(known, n); return md.draft(known, h < 0 ? n : h); };
// a scroller that cannot go past its end, and counts what is written to it
function scroller(el, high, client) {
  let top = 0, was = 0; const s = { writes: 0, drift: 0, end: () => Math.max(0, high() - client), move: (d) => { top = Math.max(0, Math.min(s.end(), s.at() + d)); }, at: () => Math.min(top, s.end()) };
  Object.defineProperty(el, "clientHeight", { configurable: true, get: () => client });
  // (drift: the browser moves the page a little when it grows, to keep what is read in place)
  Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => { const h = high(); if (h > was && was) top += s.drift; was = h; return h; } });
  Object.defineProperty(el, "scrollTop", { configurable: true, get: () => s.at(), set: (v) => { s.writes++; top = Math.max(0, Math.min(s.end(), v)); } });
  s.off = () => s.end() - s.at();
  return s;
}
const FEW = "So it goes on for a while, line after line, and the page grows with it. ";
const event = (w, type, o) => Object.assign(new w.Event(type, { bubbles: true }), o);
// Quick Ask's own page
async function quick() {
  const w = createWindow({ html: '<!doctype html><html><head></head><body><div id="qa"></div></body></html>', width: 380, height: 460 }), st = { now: 1e6, poll: {}, still: false };
  w.__HERMES_QUICKASK__ = true; fill(w); w.performance.now = () => st.now;
  w.matchMedia = (q) => ({ matches: st.still && /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  w.__routes = { "/api/health": { ok: true, model_online: true }, "/api/models": { active: "org/M", models: [{ id: "org/M", label: "Test 9B" }] }, "/api/claude/escalate": { enabled: false }, "/api/update/check": {}, "/api/history": { messages: [] }, "/api/clip/actions": { ok: false },
    "/api/chat/poll": () => Object.assign({ state: "running", text: "", status: "", approval: null, done: false, reply: "", deep: null }, st.poll), "/api/chat": { ok: true, job: "J1" } };
  for (const f of ["aux_md.js", "aux_flow.js", "aux_quickask.js"]) w.__run(file(f), f);
  await w.__tick(12);
  const c = { w, st, m: w.document.querySelector(".qa-th") }, take = (ms) => { const due = w.__timers.filter((t) => ms.includes(t.ms)); due.forEach((t) => w.__timers.splice(w.__timers.indexOf(t), 1)); due.forEach((t) => t.fn.apply(null, t.args)); };
  c.frame = () => { st.now += 16; take([16]); };
  c.poll = async (p) => { st.poll = p; take([700, 220]); await w.__tick(); };
  c.start = async () => { w.document.getElementById("qa-in").value = "go"; w.__click(w.document.querySelector(".qa-go")); await w.__tick(); };
  return c;
}

(async function main() {
  await scenario("draft: no raw sign at any length", async function () {
    const bad = [];
    for (let n = 1; n <= RICH.length; n++) {
      const seen = md.render(held(RICH.slice(0, n))).replace(/<pre>[\s\S]*?<\/pre>/g, "").replace(/2 \*|Sings \|/g, "").replace(/<[^>]+>/g, "");
      if (/\*|`|~~|\||\]|\[|(^|\n)\s*(#|&gt;)|---/.test(seen)) bad.push(seen.slice(-24));
    }
    T.check("bold, code, strike, link, table, heading, fence, quote: none shows its signs", bad.length === 0, bad.slice(0, 4));
    T.check("a finished text is drawn the same with it", md.render(md.draft(RICH)) === md.render(RICH));
    T.check("signs that mean nothing stay", /2 \* 3 = 6/.test(md.render(md.draft("so 2 * 3 = 6 and a_b"))) && /a_b/.test(md.render(md.draft("so a_b"))));
    const lost = [], late = [], where = [];
    for (const [k, s] of Object.entries(LONE)) for (let n = 1; n <= s.length; n++) for (const more of [0, 30]) {
      if (n < s.length && !/\s/.test(s[n - 1])) continue;
      const all = squash(plain(s)), a = squash(plain(held(s.slice(0, n + more), n))), b = squash(plain(md.draft(s.slice(0, n + more), n)));
      if (!all.startsWith(a)) lost.push([k, more, a.slice(-20)]);
      if (!all.startsWith(b)) late.push([k, more, b.slice(-20)]);
      if (!all.startsWith(squash(s.slice(0, n)))) where.push(k);
    }
    T.check("a lone sign is never missing, before it is explained or after (*.log, _headers, 5 *10, arr[0, [0, 1), **kwargs, |x|, `, <)", !lost.length && !late.length && !where.length, [lost.slice(0, 3), late.slice(0, 3), where.slice(0, 2)]);
    T.check("...and nothing after it is drawn as if it were a mark", Object.values(LONE).every((s) => !/<(em|strong|a |code|table)/.test(md.render(md.draft(s)))));
    T.check("hold() says where the first unexplained one stands", md.hold("Delete *.log files", 18) === 7 && md.hold("so [0, 2", 8) === 3 && md.hold("|x| is", 6) === 0 && md.hold("a <thi", 6) === 2);
    T.check("...from where it is asked, and only until the known words explain it", md.hold("Delete *.log files", 18, 8) === -1 && md.hold("so *it is* so", 6) === -1 && md.hold("a [0] b", 5) === -1 && md.hold("2 * 3 a_b a[0", 13) === -1);
    T.check("a mark cut in two is closed as the whole will be", md.render(md.draft("so *it is* so", 6)) === "<p>so <em>it</em></p>" && md.render(md.draft("see [the way](https://e.org/a_(b)) now", 8)) === '<p>see <a href="https://e.org/a_(b)" target="_blank" rel="noopener">the</a></p>'
      && md.render(md.draft("**A `b c` d** e", 7)) === "<p><strong>A <code>b</code></strong></p>", [md.draft("so *it is* so", 6), md.draft("see [the way](https://e.org/a_(b)) now", 8), md.draft("**A `b c` d** e", 7)]);
    T.check("markup in it is still text", !/<(img|script)/.test(md.render(md.draft('**<img src=x onerror=a()> [<script>x](htt'))));
  });

  const c0 = await boot(), F = c0.w.hermesFlow;
  await scenario("settled: what is done stays as it is drawn", async function () {
    const docs = [RICH, "- a\n\n- b\n\n  still b\n\nafter\n\nend", "```\na\n\nb\n```\n\nx\n\ny", "one\n\n<think>\n\nhm\n\nmore\n\n</think>\n\nso\n\nit", "| a |\n\n|---|\n\nx", "a\n\n1. b\n\n2. c\n\nd\n\n    e\n\nf", "> q\n\n> r\n\ns\n\nt", "~~~\n```\n\nin\n~~~\n\nout\n\nz"];
    const bad = []; let most = 0;
    for (const doc of docs) for (let n = 1; n <= doc.length; n++) {
      const s = doc.slice(0, n), k = F.settled(s); most = Math.max(most, k);
      if (k && (md.render(s) !== md.render(s.slice(0, k)) + md.render(s.slice(k)) && md.render(s) !== md.render(s.slice(0, k)) + "\n" + md.render(s.slice(k)))) bad.push([n, k, s.slice(-20)]);
      if (k && !md.render(doc).startsWith(md.render(s.slice(0, k)))) bad.push(["later", n, k]);
    }
    T.check("at every length, and whatever follows", bad.length === 0, bad.slice(0, 3));
    T.check("it does settle", most > RICH.length / 2, most);
  });

  await scenario("words come in evenly, and never late", async function () {
    const c = await boot(), sizes = [], late = [], seen = [];
    await c.start({ text: "" });
    const cps = 190, known = []; let n = 0, at = c.st.now, node = null, kept = true;
    for (let i = 0; i < 700 && n < RICH.length; i++) {
      if (i % 14 === 0) { n = Math.min(RICH.length, Math.floor((c.st.now - at) / 1000 * cps)); await c.poll({ text: RICH.slice(0, n) }); known.push([c.st.now, plain(md.draft(RICH.slice(0, n))).replace(/\s+/g, "").length]); }
      const was = c.text(); c.frame(); const now = c.text();
      if (now !== was) { sizes.push(now.length - was.length); seen.push(now); }
      const k = known.find((k) => k[1] > now.replace(/\s+/g, "").length + 1); if (k) late.push(c.st.now - k[0]);
      const p = c.md() && c.md().querySelector("p"); if (p && p.firstChild) { if (node && p.firstChild !== node) kept = false; node = p.firstChild; }
    }
    sizes.sort((a, b) => a - b);
    T.check("a lump is a word or two (median), and most are small", sizes[sizes.length >> 1] <= 12 && sizes[Math.floor(sizes.length * .95)] <= 40, [sizes[sizes.length >> 1], sizes[Math.floor(sizes.length * .95)], sizes[sizes.length - 1]]);
    T.check("never more than half a second behind", Math.max(...late) <= 500, Math.max(...late));
    T.check("only ever more, in order", seen.every((s, i) => !i || s.replace(/\s+/g, "").startsWith(seen[i - 1].replace(/\s+/g, "").slice(0, -12))), seen.length);
    T.check("the first paragraph kept its text node", kept && !!node);
    T.check("it asks more often while words come", c.wait() === 220, c.wait());
    await c.poll({ text: RICH, reply: RICH, done: true, persisted: true });
    { const x = c.md().innerHTML, y = c.w.__run("renderMd")(RICH); let k = 0; while (k < y.length && x[k] === y[k]) k++;
      T.check("the end is renderMd(reply), at once", x === y, [x.slice(Math.max(0, k - 40), k + 60), y.slice(Math.max(0, k - 40), k + 60)]); }
    for (let i = 0; i < 40; i++) c.frame();
    T.check("and then no frame is asked for", c.frames() === 0 && !c.w.hermesFlow.busy(), c.frames());
  });

  await scenario("...whatever they wait for", async function () {
    // text at tps tokens a second, heard of every 224 ms -> what stood on the page, and how late
    const stream = async (text, tps) => {
      const c = await boot(); await c.start({ text: "" });
      const toks = text.match(/\s*[^\s]{1,5}/g), all = squash(plain(text)), at = c.st.now, known = [], seen = []; let late = 0, have = "";
      for (let i = 0; have.length < text.length && i < 6000; i++) {
        if (i % 14 === 0) { have = toks.slice(0, Math.floor((c.st.now - at) / 1000 * tps)).join(""); if (have.length >= text.length) break; await c.poll({ text: have }); known.push([c.st.now, squash(have).replace(/[|*-]/g, "").length]); }
        c.frame(); const now = squash(c.text()); if (!seen.length || seen[seen.length - 1] !== now) seen.push(now);
        const k = known.find((k) => k[1] > now.replace(/[|*-]/g, "").length); if (k) late = Math.max(late, c.st.now - k[0]);
      }
      return { c, late, seen, wrong: seen.filter((s) => !all.startsWith(s)), lump: Math.max(...seen.map((s, i) => i ? s.length - seen[i - 1].length : 0)), have };
    };
    const CELL = "A transformer by the socket feeds thin cable that you can lay under the mulch yourself now", LAST = "Bright and steady all year round though the cable has to be buried deep and then connected";
    const TABLE = "So:\n\n| Option | What it is like | Price |\n|---|---|---|\n| Low | " + CELL + " | 12 |\n| Main | " + LAST + " | 40 |\n\nI would take the first.";
    let ends = new Set(), n = 0; for (const word of TABLE.replace(/\n\|[-|]+/, "").replace(/\|/g, " ").trim().split(/\s+/)) ends.add(n += word.length);
    let r = await stream(TABLE, 20);
    T.check("a table with cells of 90 letters, 20 tokens a second: never half a second late", r.late <= 500, r.late);
    T.check("...its words come a few at a time, and whole", r.lump <= 45 && !r.wrong.length && r.seen.every((s) => ends.has(s.length) || !s), [r.lump, r.wrong[0], r.seen.find((s) => s && !ends.has(s.length))]);
    r = await stream(TABLE, 47); const lumps = r.seen.map((s, i) => i ? s.length - r.seen[i - 1].length : 0).sort((a, b) => b - a);
    T.check("...nor at 47, and one lump of more than a few words at most", r.late <= 500 && lumps[0] <= 32 && lumps[1] <= 16 && !r.wrong.length, [r.late, lumps.slice(0, 4), r.wrong[0]]);
    r = await stream(RICH.split("\n\n").filter((p) => !/^```|^>|^---/.test(p)).join("\n\n"), 40);
    T.check("marks that are explained in time never show their signs on the page", !r.wrong.length && r.seen.length > 60, [r.seen.length, r.wrong.slice(0, 3).map((s) => s.slice(-24))]);
    r = await stream("Read https://example.org/a/very/long/address/that/goes/on/and/on/for/a/while.html before you start.", 5);
    T.check("a long address, 5 tokens a second: neither", r.late <= 500 && !r.wrong.length, [r.late, r.wrong[0]]);
    for (const k of ["star", "half", "kw", "size"]) {
      r = await stream(LONE[k] + " " + FEW.repeat(3), 40);
      T.check(LONE[k].slice(0, 26) + "...: read as it is written at every moment, and no later", r.late <= 500 && !r.wrong.length && r.seen.length > 20, [r.late, r.seen.length, r.wrong.slice(0, 2)]);
    }
    { const c = await boot(), first = "So here you can *do it this "; let seen = ""; await c.start({ text: "" }); await c.poll({ text: first.slice(0, 9) }); await c.poll({ text: first });
      for (let i = 0; i < 24; i++) { c.frame(); seen = c.text(); if (/\*/.test(seen)) break; }
      await c.poll({ text: first + "way* if you like, and go on" }); for (let i = 0; i < 12; i++) { c.frame(); if (/\*/.test(c.text())) seen = c.text(); }
      T.check("a sign the known words do not explain yet: those behind it wait a moment, then it is drawn as what it is", seen === "So here you can" && /<em>do it this/.test(c.md().innerHTML), [seen, c.md().innerHTML]); }
    const c = await boot(), one = "The first one is a [0]"; await c.start({ text: "" }); await c.poll({ text: one.slice(0, 5) }); await c.poll({ text: one });
    for (let i = 0; i < 20; i++) c.frame();
    const soon = c.text(); for (let i = 0; i < 12; i++) c.frame();
    T.check("the reply pauses behind a bracket: it is there, as written, and no frame is asked for", soon === "The first one is a" && c.text() === one && c.frames() === 0, [soon, c.text(), c.frames()]);
  });

  await scenario("the end is followed, and who goes up is let go", async function () {
    for (const where of ["the chat", "Quick Ask"]) {
      const open = async (still) => {
        const c = where === "the chat" ? await boot() : await quick(); c.st.live = !still; c.st.still = still;
        let fixed = 0; const high = () => fixed || 300 + 20 * Math.ceil(c.m.textContent.length / 40), s = scroller(c.m, high, 300);
        c.hold = () => { fixed = high(); };
        await c.start({ text: "" }); let text = FEW; await c.poll({ text });
        c.more = async (k, frames, much) => { for (let i = 0; i < k; i++) { await c.poll({ text: text += FEW.repeat(much || 1) }); for (let j = 0; j < (frames || 14); j++) c.frame(); } };
        await c.more(5); for (let i = 0; i < 40; i++) c.frame();
        c.lump = async () => { await c.poll({ text: text += FEW.repeat(30) }); c.frame(); };
        c.s = s; return c;
      };
      let c = await open(true); await c.more(4, 14, 3);
      T.check(where + ": reduced motion, at the end all the time", c.s.off() === 0 && c.s.at() > 100, [c.s.off(), c.s.at()]);
      c = await open(false); T.check(where + ": (at the end while words come)", c.s.off() === 0 && c.s.at() > 100, [c.s.off(), c.s.at()]);
      c.s.drift = 6; await c.lump(); T.check(where + ": a lump of many lines, at once", c.s.off() === 0 && c.s.at() > 800, [c.s.off(), c.s.at()]);
      c = await open(false); let hid = true; Object.defineProperty(c.w.document, "hidden", { configurable: true, get: () => hid });
      c.w.document.dispatchEvent(new c.w.Event("visibilitychange")); await c.more(4, 14, 3); const away = c.s.off();
      hid = false; c.w.document.dispatchEvent(new c.w.Event("visibilitychange")); await c.more(2); for (let i = 0; i < 40; i++) c.frame();
      T.check(where + ": hidden for a while, at the end then and after", away === 0 && c.s.off() === 0, [away, c.s.off()]);

      for (const px of [1, 4]) {
        c = await open(false); const was = c.s.at();
        await c.poll({ text: FEW.repeat(8) });
        for (let i = 0; i < 40; i++) { c.s.move(-px); c.frame(); }
        T.check(where + ": up by " + px + " px a frame, and never pulled back", was - c.s.at() === 40 * px, [was - c.s.at(), 40 * px]);
        await c.more(2); const w = c.s.writes; await c.more(2);
        T.check(where + ": ...then nothing is written to its scroll", c.s.writes === w && was - c.s.at() === 40 * px, [c.s.writes - w]);
        c.s.move(1e6); await c.more(3); for (let i = 0; i < 40; i++) c.frame();
        T.check(where + ": ...and down at the end it follows again", c.s.off() === 0, c.s.off());
      }
      for (const [name, type, o] of [["the Up key", "keydown", { key: "ArrowUp" }], ["the wheel", "wheel", { deltaY: -3 }]]) {
        c = await open(false); c.m.dispatchEvent(event(c.w, type, o)); let w = c.s.writes; await c.more(1);
        T.check(where + ": " + name + " goes up: nothing is written while that scroll starts", c.s.writes === w, c.s.writes - w);
      }
      c = await open(false); c.hold(); const w = c.s.writes, n = c.m.textContent.length; await c.more(1);
      T.check(where + ": and nothing for words that add no line (a write would end the reader's scroll)", c.s.writes === w && c.m.textContent.length > n, c.s.writes - w);
    }
  });

  const A = "I will read the file first, then say what I would change in it. ", B = A + "The menu is hidden on small screens, and the old build can go next.";
  const under = async (c) => { await c.start({ text: "" }); await c.poll({ text: A.slice(0, 20) }); for (let i = 0; i < 10; i++) c.frame(); await c.poll({ text: A }); c.frame(); };
  await scenario("the buffer is out at once", async function () {
    let c = await boot(); await under(c);
    T.check("(setup) some of it is still held", c.text().length < A.trim().length, c.text());
    await c.poll({ text: B, state: "approval", approval: { approval_id: "a1", command: "rm -rf build", description: "delete" } });
    const card = c.m.querySelector(".approval");
    T.check("an approval: all words are there, and the card, in one go", c.text() === B && !!card && !card.style.opacity && !/opacity|transform/.test(card.style.cssText || ""), c.text());
    T.check("...and it asks at the usual pace while it waits", c.wait() === 700, c.wait());

    c = await boot(); await under(c);
    await c.poll({ text: A, steps: [{ id: "s1", tool: "read_file", kind: "reading", label: "Reading a file", detail: "a", at: 1, ms: null, state: "running", after: A.length }] });
    T.check("a step: what was said before it is whole", [...c.m.querySelectorAll(".bubble.bot .md")].some((e) => e.textContent === A.trim()), [...c.m.querySelectorAll(".md")].map((e) => e.textContent));

    c = await boot(); await under(c); c.w.__run("chatInflight.add(session);stopTurn()");
    T.check("Stop, on the press", c.text() === A.trim(), c.text());

    c = await boot(); await c.start({ text: "" }); await c.poll({ text: A.slice(0, 20) }); for (let i = 0; i < 30; i++) c.frame();
    await c.poll({ text: A + "word after word ".repeat(70) }); const half = c.text().length; for (let i = 0; i < 31; i++) c.frame();
    T.check("a big lump is let out too, and all of it within half a second", half < 100 && c.text().length === (A + "word after word ".repeat(70)).trim().length, [half, c.text().length]);

    c = await boot(); await under(c); c.st.live = false; c.frame();
    T.check("reduced motion switched on", c.text() === A.trim(), c.text());
    await c.poll({ text: B }); T.check("...the next words at once, with no frame asked for", c.text() === B && c.frames() === 0, [c.text(), c.frames()]);

    c = await boot(); await under(c);
    Object.defineProperty(c.w.document, "hidden", { configurable: true, get: () => true });
    c.w.document.dispatchEvent(new c.w.Event("visibilitychange"));
    T.check("the page goes to the background", c.text() === A.trim(), c.text());

    c = await boot(); await under(c); c.st.now += 1500; await c.poll({ text: B });
    T.check("a window that gets no frames never waits for one", c.text() === B, c.text());
  });

  await scenario("nothing is played that was there", async function () {
    let c = await boot(); await c.start({ text: A });
    T.check("words from before this window looked are there at once", c.text() === A.trim(), c.text());
    c = await boot(); await c.start({ text: "" }); await c.poll({ text: "", reply: RICH, done: true, persisted: true });
    T.check("a reply that comes whole too", c.md().innerHTML === c.w.__run("renderMd")(RICH));
    c = await boot(); await c.start({ text: "" }); await c.poll({ text: '<img src=x onerror="a()"> **<script>x</scr' }); for (let i = 0; i < 60; i++) c.frame();
    T.check("markup stays text on its way in", !c.md().querySelector("img,script") && /<img src=x/.test(c.text()), c.md().innerHTML);
  });

  await scenario("without the file the page writes as before", async function () {
    const c = await boot(); c.w.hermesFlow = undefined; await c.start({ text: "" }); await c.poll({ text: A });
    T.check("at once, every 700 ms", c.text() === A.trim() && c.wait() === 700, [c.text(), c.wait()]);
    T.check("both windows load it", /<script src="\/aux_flow\.js"><\/script>/.test(file("index.html")) && /"\/aux_flow\.js"/.test(file("aux_quickask.js")));
  });
  T.done();
})();
