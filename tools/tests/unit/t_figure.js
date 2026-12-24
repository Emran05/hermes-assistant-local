// t_figure.js — aux_figure.js, the few hundred dots that show what the assistant
// is doing (window.HermesFigure). It runs the real file on a page whose clock,
// frames, timers, observers and canvas are this suite's own, so every picture
// and every request for a frame can be counted:
//   - the file: at most 28 KB, no dependency, network, HTML writes or logos
//   - the 19 states, each drawn with at most 900 dots in at most 60 paths, all
//     inside the canvas, in the page's own colours, in every palette of the real
//     index.html
//   - 60 pictures a second; none and no request while still, hidden,
//     off screen, removed or destroyed. "waiting" breathes for 20 s, then stands;
//     the empty page rests 40 s after the last hand
//   - motion: a change starts from the picture and the speed that were there, no
//     dot jumps, loops join, 30 and 120 pictures a second show the same thing
//   - reduced motion: one still pose per state, however it is switched on
//   - hit() and rate() are facts and nothing else moves with them
//   - wrong input never throws, nor does a page without canvas
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { harness } = require("./_a11y_dom.js");
const T = harness();
const REPO = process.env.HERMES_REPO || path.resolve(__dirname, "..", "..", "..");
const FILE = path.join(REPO, "dashboard", "aux_figure.js");
const SRC = fs.readFileSync(FILE, "utf8");
const HTML = fs.readFileSync(path.join(REPO, "dashboard", "index.html"), "utf8");

const STATES = ["idle", "home", "starting", "thinking", "searching", "reading", "running", "files", "editing", "screen", "memory",
  "skill", "delegating", "claude", "writing", "waiting", "done", "stopped", "failed"];
const STILL = ["idle", "waiting", "done", "stopped", "failed"];           // these come to rest; only "waiting" breathes a few times first
const MOVING = STATES.filter(s => STILL.indexOf(s) < 0);
const DARK = { muted: "#A1A1A6", faint: "#8C8C92", iris: "#98A2FF", warn: "#E0A84A", bad: "#EA5A5F" };
const LIGHT = { muted: "#525252", faint: "#737373", iris: "#5159E0", warn: "#B45309", bad: "#DC2626" };

// ---- a page with a clock that only this suite turns ------------------------
function page(opts) {
  opts = opts || {};
  const p = { ms: 1000, frames: 0, timers: 0, pictures: [], css: Object.assign({}, DARK), hidden: false, reduce: !!opts.reduce };
  let id = 0, jobs = [];
  const attrs = {}, docL = [], mqL = [], mos = [], ios = [];
  const root = { hasAttribute: k => k in attrs };
  function canvas() {
    const c = { tag: "canvas", width: 300, height: 150, style: {}, attrs: {}, isConnected: false, parent: null,
      setAttribute(k, v) { this.attrs[k] = v; },
      getBoundingClientRect() { const w = +/width:([\d.]+)px/.exec(this.style.cssText)[1]; return { x: 0, y: 0, width: w, height: w }; },
      remove() { if (this.parent) this.parent.kids = this.parent.kids.filter(x => x !== this); this.parent = null; this.isConnected = false; },
      getContext() {
        if (opts.noContext) return null;
        let path = [];                                     // many dots are one path
        return { fillStyle: "", clearRect(x, y, w, h) { p.pictures.push({ at: p.ms, w: w, h: h, dots: [], paths: 0, canvas: c }); },
          beginPath() { path = []; }, moveTo() {}, arc(x, y, r) { if (!(r >= 0)) throw new Error("IndexSizeError"); path.push({ x, y, r }); },
          fill() { p.last().paths++; path.forEach(d => p.pictures[p.pictures.length - 1].dots.push(Object.assign({ colour: this.fillStyle }, d))); } };
      } };
    return c;
  }
  const win = {
    document: { documentElement: root, createElement: t => (t === "canvas" ? canvas() : { tag: t }),
      addEventListener(k, f) { if (k === "visibilitychange") docL.push(f); }, get hidden() { return p.hidden; } },
    performance: { now: () => p.ms }, devicePixelRatio: opts.dpr || 1, console,
    matchMedia: q => ({ get matches() { return /reduced-motion/.test(q) ? p.reduce : false; }, addEventListener(k, f) { mqL.push(f); } }),
    getComputedStyle: () => ({ getPropertyValue: k => (p.css[k.slice(2)] ? " " + p.css[k.slice(2)] : "") }),
    MutationObserver: class { constructor(f) { this.f = f; } observe(el, o) { mos.push(this); p.watched = o.attributeFilter; } },
    IntersectionObserver: class { constructor(f) { this.f = f; this.on = false; ios.push(this); } observe(el) { this.el = el; this.on = true; }
      disconnect() { this.on = false; } },
    requestAnimationFrame(f) { p.frames++; jobs.push({ id: ++id, at: p.ms + (opts.raf || 16), f, raf: true }); return id; },
    cancelAnimationFrame(i) { jobs = jobs.filter(j => j.id !== i); },
    setTimeout(f, ms) { p.timers++; jobs.push({ id: ++id, at: p.ms + ms, f }); return id; },
    clearTimeout(i) { jobs = jobs.filter(j => j.id !== i); }
  };
  if (opts.lacks) opts.lacks.forEach(k => delete win[k]);
  win.window = win;
  vm.createContext(win);
  vm.runInContext(opts.src || SRC, win, { filename: "aux_figure.js" });
  p.win = win; p.F = win.HermesFigure;
  p.box = () => ({ kids: [], appendChild(c) { this.kids.push(c); c.parent = this; c.isConnected = true; } });
  p.run = sec => {
    const end = p.ms + sec * 1000;
    for (;;) {
      jobs.sort((a, b) => a.at - b.at || a.id - b.id);
      if (!jobs.length || jobs[0].at > end) break;
      const j = jobs.shift(); p.ms = Math.max(p.ms, j.at); j.f(p.ms);
    }
    p.ms = end;
  };
  p.see = v => ios.filter(o => o.on).forEach(o => o.f([{ isIntersecting: !v }, { isIntersecting: v }]));   // only the last entry counts
  p.hide = v => { p.hidden = v; docL.forEach(f => f()); };
  p.root = (k, v) => { if (v === null) delete attrs[k]; else attrs[k] = v; mos.forEach(m => m.f([])); };
  p.os = v => { p.reduce = v; mqL.forEach(f => f()); };
  p.make = (state, size) => { p.host = p.box(); const f = p.F.create(p.host, { state, size: size || 44 }); p.see(true); return f; };
  p.count = sec => { const a = [p.frames, p.timers, p.pictures.length]; p.run(sec);
    return { frames: p.frames - a[0], timers: p.timers - a[1], pictures: p.pictures.length - a[2] }; };
  p.last = () => p.pictures[p.pictures.length - 1];
  return p;
}
const quietPage = c => c.frames === 0 && c.timers === 0 && c.pictures === 0;
const look = pic => sorted(pic).dots.map(d => [d.x, d.y, d.r].map(v => v.toFixed(2)).join()).join(";") + "|" + sorted(pic).dots.map(d => d.colour).join(";");
function sorted(pic) { return { dots: pic.dots.slice().sort((a, b) => a.x - b.x || a.y - b.y) }; }
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join();
const hues = pic => new Set(pic.dots.map(d => /^rgba\(([\d.]+,[\d.]+,[\d.]+),/.exec(d.colour)[1]));

(function main() {
  console.log("the file");
  T.check("at most 28 KB", Buffer.byteLength(SRC) <= 28672, Buffer.byteLength(SRC));
  const code = SRC.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/ .*$/gm, "");
  T.check("no dependency, network, storage, timer loop or HTML writes",
    !/\b(import|require|fetch|XMLHttpRequest|eval|localStorage|setInterval|innerHTML|insertAdjacent|HermesAnim|gsap|Motion|anime)\b/.test(code));
  T.check("flat: no shadow, blur, gradient or fixed colour", !/shadow|blur|gradient|filter\s*=|#[0-9a-f]{3,8}\b/i.test(code));
  T.check("a second load changes nothing", (() => { const p = page(), was = p.F; vm.runInContext(SRC, p.win); return p.win.HermesFigure === was; })());
  T.check("it loads without a document", (() => { try { vm.runInNewContext(SRC, {}); return true; } catch (e) { return false; } })());

  console.log("the palettes of index.html");
  Object.keys(DARK).forEach(k => {
    const vals = [], re = new RegExp("--" + k + ":\\s*([^;]+);", "g"); let m;
    while ((m = re.exec(HTML))) vals.push(m[1].trim());
    T.check("--" + k + " is a 6-digit hex in every palette", vals.length >= 4 && vals.every(v => /^#[0-9a-f]{6}$/i.test(v)), vals.join(" "));
  });

  console.log("the pictures");
  const p0 = page();
  T.check("the 19 states", p0.F.states.join() === STATES.join(), p0.F.states.join());
  const out = pic => pic.dots.reduce((m, d) => Math.max(m, d.r - d.x, d.r - d.y, d.x + d.r - pic.w, d.y + d.r - pic.h), -99);
  STATES.forEach(s => {
    const p = page(), f = p.make(s, 120);
    p.run(9);
    const worst = Math.max.apply(null, p.pictures.map(out));
    T.check(s + ": 900 dots and 60 paths at most, inside the canvas", p.pictures.length > 0 && worst <= .5 &&
      p.pictures.every(x => x.dots.length <= 900 && x.dots.length >= 17 && x.paths <= 60), worst.toFixed(2) + " " + Math.max.apply(null, p.pictures.map(x => x.paths)));
    const tone = s === "waiting" ? "warn" : s === "failed" ? "bad" : s === "idle" || s === "stopped" ? "faint" : "muted";
    const seen = new Set(p.pictures.slice(-400).flatMap(x => [...hues(x)]));
    const between = [...seen].every(c => { const a = rgb(DARK[tone]).split(",").map(Number), b = rgb(DARK.iris).split(",").map(Number);
      return c.split(",").every((v, i) => v >= Math.min(a[i], b[i]) && v <= Math.max(a[i], b[i])); });
    T.check(s + ": drawn in --" + tone + (STILL.indexOf(s) < 0 ? " and --iris" : " alone"), STILL.indexOf(s) < 0 ? between && seen.size > 1 : seen.size === 1 && seen.has(rgb(DARK[tone])));
    f.destroy();
  });
  [16, 20, 44, 152].forEach(size => {
    const all = STATES.map(s => { const p = page(); p.make(s, size); p.run(4); return Math.max.apply(null, p.pictures.map(out)); });
    T.check("inside the canvas at " + size + " px too", Math.max.apply(null, all) <= .6, Math.max.apply(null, all).toFixed(2));
  });
  const poses = STATES.map(s => { const p = page({ reduce: true }); p.make(s, 120); return look(p.last()); });
  T.check("no two states share a still pose", new Set(poses).size === STATES.length);
  (() => {
    const p = page(); p.make("thinking", 44);
    const c = p.host.kids[0];
    T.check("one canvas, hidden from assistive technology", p.host.kids.length === 1 && c.attrs["aria-hidden"] === "true");
    T.check("44 px on the page, at least 2 device pixels each", /width:44px;height:44px/.test(c.style.cssText) && c.width === 88 && c.height === 88);
    const q = page({ dpr: 2.44 }); q.make("thinking", 44);
    T.check("sharp at 122% zoom", q.host.kids[0].width === 107);
  })();

  console.log("the pace");
  MOVING.forEach(s => {
    const p = page(), c = (p.make(s), p.run(1), p.count(4));
    T.check(s + ": moves, a picture for each of a screen's 60 frames", c.pictures >= 236 && c.pictures <= 251 && c.frames <= 251, JSON.stringify(c));
  });
  (() => {
    const p = page({ raf: 8.33 }), c = (p.make("thinking"), p.run(1), p.count(4));
    T.check("nor more on a screen of 120", c.pictures >= 230 && c.pictures <= 245 && c.frames <= 490, JSON.stringify(c));
  })();
  (() => {
    const p = page(); p.make("running"); p.run(1);
    const lit = []; const n = p.pictures.length; p.run(5.5);
    p.pictures.slice(n).forEach(x => { const d = x.dots.filter(e => e.colour.indexOf(rgb(DARK.iris)) === 5)[0]; lit.push(+/,([\d.]+)\)$/.exec(d.colour)[1] > .5); });
    const flips = lit.filter((v, i) => i && v && !lit[i - 1]).length;
    T.check("the caret blinks less than once a second", flips >= 4 && flips <= 5, flips);
  })();

  console.log("no frame is asked for");
  STILL.forEach(s => {
    const p = page(); p.make(s); if (s === "waiting") p.run(21); T.check(s + ": from the start", quietPage(p.count(5)));
    const q = page(), f = q.make("thinking"); q.run(1); f.set(s); q.run(s === "waiting" ? 21 : 2);
    T.check(s + ": once the change is over", quietPage(q.count(5)));
  });
  (() => {                                                  // the empty page: 40 s after the last hand it comes to rest
    const p = page(), f = p.make("home", 152), rests = () => { p.run(38); const goes = p.count(1).pictures > 20; p.run(8); return goes && quietPage(p.count(5)); };
    T.check("home: 40 s after it came", rests());
    f.near(60, 60); T.check("home: the pointer wakes it, and 40 s later it rests", p.count(1).pictures > 20 && rests());
    f.tap(); T.check("home: so does a key", p.count(1).pictures > 20 && rests());
    f.near(); f.set("home"); p.run(9); T.check("home: neither the pointer leaving nor the same state keeps it awake for good", (p.run(40), quietPage(p.count(5))));
  })();
  MOVING.forEach(s => {
    const p = page(), f = p.make(s); p.run(1); f.still(); p.run(2);
    const c = p.count(5), was = look(p.last()); f.set(s); p.run(1);
    T.check(s + ": still(), until the next set()", quietPage(c) && p.count(1).pictures > 20 && look(p.last()) !== was);
  });
  (() => {
    const p = page(), f = p.make("thinking"); p.run(1);
    p.see(false); p.run(.1); T.check("off screen", quietPage(p.count(5)));
    f.set("searching"); p.run(.1); const c = p.count(5);
    T.check("a set() off screen asks for none", quietPage(c));
    p.see(true); T.check("back on screen it goes on", p.count(1).pictures > 20);
    p.hide(true); p.run(.1); T.check("page hidden", quietPage(p.count(5)));
    p.hide(false); T.check("page shown again it goes on", p.count(1).pictures > 20);
    const canvas = p.host.kids[0]; canvas.remove(); p.run(.1);
    T.check("removed from the page", quietPage(p.count(5)));
    p.host.appendChild(canvas); p.see(true); T.check("put back it goes on", p.count(1).pictures > 20);
    f.destroy(); p.run(.1); T.check("destroyed: the canvas is gone", p.host.kids.length === 0);
    const asked = p.frames; f.set("reading").hit(3).rate(50).near(9, 9).tap().still().set("writing"); p.see(true); p.hide(true); p.hide(false); p.root("data-theme", "light"); p.run(.1);
    p.run(5); T.check("destroyed: nothing wakes it", p.frames === asked);
    const n = p.pictures.length; p.root("data-theme", "dark"); T.check("destroyed: a theme change does not draw it", p.pictures.length === n);
  })();

  console.log("changes");
  (() => {
    const p = page(), f = p.make("thinking", 120); p.run(1);
    const before = p.last(); f.set("searching"); const first = p.last();
    T.check("a change starts from the picture that was there", first !== before && far(before, first) < 4, far(before, first).toFixed(1));
    const n = p.pictures.length; p.run(.6);
    let jump = 0; for (let i = n + 1; i < p.pictures.length; i++) jump = Math.max(jump, p.pictures[i].dots.length);
    T.check("never more than 900 dots on the way", jump <= 900 && f.set("searching") === f);
    ["reading", "running", "files", "thinking", "writing", "claude", "done"].forEach(s => { f.set(s); p.run(.05); });
    p.run(2); const q = page(); q.make("done", 120);
    T.check("a storm of changes ends in the last one", look(sorted(p.last())) === look(sorted(q.last())));
    T.check("and then rests", quietPage(p.count(3)));
    const g = p.make("thinking"); p.run(.5); const m = p.frames; g.set("thinking"); g.set("nonsense"); g.set("other");
    T.check("the same state again, or an unknown one while thinking, changes nothing", p.frames === m);
  })();
  function far(a, b) {                                    // the longest way from a dot of b to the nearest of a
    return Math.max.apply(null, b.dots.map(d => Math.min.apply(null, a.dots.map(e => Math.hypot(d.x - e.x, d.y - e.y)))));
  }

  // Every dot is drawn here, seen or not, so number i of one picture is number i
  // of the next. The figure is 13 steps wide; STEP is the time between pictures.
  const ALL = SRC.replace("const doing =", "window.__dots = () => dots.map(d => ({ x: d.x + HALF, y: d.y + HALF, ink: min(1, d.r/.15)*d.a }));\n const doing =");
  T.check("(the pictures below hold every dot)", ALL !== SRC);
  const STEP = .0125;
  const film = state => {
    const p = page({ src: ALL, raf: STEP * 1000 }), f = p.make(state, 130);
    const shot = () => p.win.__dots();
    const draw = () => { if (p.last().at < p.ms - .001) p.root("data-theme", "dark"); return shot(); };
    const next = () => { p.run(STEP); return draw(); };
    const skip = n => { p.see(false); for (; n > 0; n -= 8) { p.run(Math.min(n, 8) * STEP); draw(); } p.see(true); return draw(); };
    return { p, f, shot, next, skip };
  };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), SEEN = .15;
  const nearest = (d, dots, ink) => dots.reduce((m, e) => (e.ink > ink ? Math.min(m, dist(d, e)) : m), 99);
  // how far the dots of b are from where those of a were heading: [mean, worst] change of speed, steps a second
  const kick = (a0, a1, b0, b1) => {
    const goes = a1.map((d, i) => ({ x: 2 * d.x - a0[i].x, y: 2 * d.y - a0[i].y, ink: d.ink }));
    const was = b1.filter((d, i) => d.ink > SEEN && b0[i].ink > SEEN).map(d => nearest(d, goes, SEEN * .5) / STEP);
    return [was.reduce((s, v) => s + v, 0) / was.length, Math.max.apply(null, was)];
  };
  (() => {
    let begin = [0, ""], cut = [0, ""], hop = [0, ""], jolt = [0, ""], apart = 0, ways = 0;
    const top = (best, v, what) => { if (v > best[0]) { best[0] = v; best[1] = what; } };
    STATES.forEach((a, i) => STATES.forEach((b, j) => {
      if (a === b || (i * 19 + j) % 19) return;
      const m = film(a); m.skip(100 + j * 3);
      let p0 = m.next(), p1 = m.next();
      if (p0.length === p1.length) { m.f.set(b); const q0 = m.shot(), q1 = m.next();
        top(begin, kick(p0, p1, q0, q1)[1], a + " > " + b);
        // the way: no dot turns up where none was, neighbours stay together
        let last = q1, before = q0;
        for (let k = 2; k < 82; k++) {
          const now = m.next();
          now.forEach(d => { if (d.ink > .35) top(hop, nearest(d, last, .08), a + " > " + b + " " + k); });
          last.forEach(d => { if (d.ink > .35) top(hop, nearest(d, now, .08), a + " > " + b + " " + k); });
          if (k < 70 && now.length === last.length && last.length === before.length) now.forEach((d, l) => {
            if (Math.min(d.ink, last[l].ink, before[l].ink) > SEEN) top(jolt, Math.hypot(d.x - 2 * last[l].x + before[l].x, d.y - 2 * last[l].y + before[l].y) / STEP, a + " > " + b + " " + k); });
          if (k === 12 || k === 18 || k === 24) now.forEach((d, l) => { if (d.ink < SEEN || !last[l]) return;
            const v = e => [now[e].x - last[e].x, now[e].y - last[e].y], own = v(l);
            const by = now.map((e, i) => [i === l || e.ink < SEEN || !last[i] ? 99 : dist(d, e), i]).sort((x, y) => x[0] - y[0]).slice(0, 3);
            by.forEach(e => { const w = v(e[1]); apart += Math.hypot(w[0] - own[0], w[1] - own[1]); ways += Math.hypot(own[0], own[1]); }); });
          before = last; last = now;
        }
      }
      // a third state, .1 to .5 s into the change
      const n = film(a); n.skip(100); n.f.set(b); n.skip(8 + (i * 5 + j * 3) % 32);
      p0 = n.next(); p1 = n.next();
      const c = STATES[(i + j * 7 + 3) % 19];
      if (c === b || p0.length !== p1.length) return;
      n.f.set(c); const r0 = n.shot(), r1 = n.next();
      top(cut, kick(p0, p1, r0, r1)[1], a + " > " + b + " > " + c);
    }));
    const say = v => v[0].toFixed(2) + " " + v[1];
    T.check("a change begins at the speed each dot had, in every one tried", begin[0] < 3, say(begin));
    T.check("and so does one that interrupts another", cut[0] < 4, say(cut));
    T.check("no dot jumps on the way", hop[0] < 1, say(hop));
    T.check("nor changes its speed at once", jolt[0] < 14, say(jolt));
    // how far a dot goes against the three beside it, for each step it goes itself
    T.check("half way neighbours travel together, no dot goes its own way", apart / ways < .4, (apart / ways).toFixed(3));
  })();
  (() => {
    let sees = 0, ends = 0;
    STATES.forEach((a, i) => { if (a === "waiting") return;
      const m = film(a); m.skip(90 + i * 5); m.f.set("waiting");
      const at35 = m.skip(27), at6 = m.skip(19); m.skip(60); const end = m.shot(), seen = d => d.ink > SEEN;
      const off = pic => pic.filter(seen).map(d => nearest(d, end, SEEN)).sort((x, y) => x - y);
      const o = off(at35); sees = Math.max(sees, o[Math.floor(o.length * .9)]); ends = Math.max(ends, off(at6).pop()); });
    T.check("waiting can be read within .35 s", sees < .6, sees.toFixed(2));
    T.check("and stands within .6 s", ends < .01, ends.toFixed(3));
  })();

  console.log("loops");
  MOVING.forEach(s => {
    const m = film(s); m.skip(80);
    let a = m.next(), b = m.next(), turn = [0], hop = 0, blink = 0; const pace = [];
    for (let k = 0; k < 900; k++) {                       // 11 s: every loopjoins at least twice
      const c = m.next(); let sum = 0;
      c.forEach((d, i) => {
        const ink = Math.min(d.ink, b[i].ink, a[i].ink);
        blink = Math.max(blink, Math.abs(d.ink - b[i].ink)); sum += Math.abs(d.ink - b[i].ink);
        if (ink < SEEN) return;
        sum += dist(d, b[i]); hop = Math.max(hop, dist(d, b[i]));
        const v = Math.hypot(d.x - 2 * b[i].x + a[i].x, d.y - 2 * b[i].y + a[i].y) / STEP; if (v > turn[0]) turn = [v, k];
      });
      pace.push(sum); a = b; b = c;
    }
    // a hand that turns quickly changes its speed by 3 steps a second at most; ink that comes out of the pen, and only it, is there at once
    T.check(s + ": joins in place and speed", hop < .4 && turn[0] < 3.4 && blink < (s === "writing" ? 1 : .65), [hop, turn[0], blink].map(v => v.toFixed(2)).join(" ") + " @" + turn[1]);
    // the longest stretch at one speed, within 5 %; rests do not count
    const most = Math.max.apply(null, pace); let long = 0;
    for (let i = 0, k = 0; k < pace.length; k++) {
      while (i < k && (pace[k] < most * .08 || Math.max.apply(null, pace.slice(i, k + 1)) > 1.05 * Math.min.apply(null, pace.slice(i, k + 1)))) i++;
      long = Math.max(long, (k - i) * STEP);
    }
    if (s !== "home") T.check(s + ": never one speed for long", long < 1, long.toFixed(2) + " s");
  });

  console.log("the clock, not the pictures");
  (() => {
    const at = raf => {
      const p = page({ raf, src: ALL }), f = p.make("thinking", 440), shots = [];
      const see = sec => { p.run(sec); p.root("data-theme", "dark"); shots.push({ dots: p.win.__dots().filter(d => d.ink > .1).map(d => ({ x: d.x * 440 / 13, y: d.y * 440 / 13 })) }); };
      p.run(1);
      ["searching", "files", "memory", "waiting", "delegating", "home"].forEach(s => { f.set(s); [.1, .2, .3, .6].forEach(see); });
      f.set("writing"); see(2.5); f.rate(20); see(.7);
      return shots;
    };
    const want = at(1000 / 60);
    [30, 120].forEach(n => {
      const got = at(1000 / n), off = Math.max(...want.map((w, i) => { const v = w.dots.map(d => Math.min(...got[i].dots.map(e => Math.hypot(d.x - e.x, d.y - e.y)))).sort((a, b) => a - b); return v[Math.floor(v.length * .98)]; }));
      T.check(n + " pictures a second show what 60 show at the same time", off < 5, off.toFixed(2) + " px of 440");
    });
  })();

  console.log("hit() and rate()");
  (() => {
    // points, not dots: on the way some dots lie on one another and look like one
    const big = pic => new Set(pic.dots.filter(d => d.r > .27 * pic.w / 13 && d.colour.indexOf(rgb(DARK.iris)) === 5)
      .map(d => Math.round(d.x / 4) + "," + Math.round(d.y / 4))).size;
    const p = page(), f = p.make("searching", 120); p.run(1.5);
    T.check("no result, no light", big(p.last()) === 0);
    f.hit(3); p.run(.6); T.check("three results light three points", big(p.last()) === 3, big(p.last()));
    f.set("reading"); p.run(.05); T.check("a set() right after waits for them", big(p.last()) === 3 || big(p.last()) === 2);
    p.run(1.5); T.check("and then goes on", big(p.last()) === 0);
    const q = page(), g = q.make("searching", 120); q.run(1.5); g.hit(4); g.set("waiting"); q.run(.02);
    T.check("waiting never waits for them", big(q.last()) < 4 && (q.run(.6), big(q.last()) === 0));
    q.run(20.4); const w = hues(q.last()); T.check("nor keeps any of their light", w.size === 1 && w.has(rgb(DARK.warn)) && quietPage(q.count(3)));
    const [r, l] = [1, 0].map(hits => { const p = page(), f = p.make("thinking", 120); p.run(1); if (hits) f.hit(5); p.run(1); return look(p.last()); });
    T.check("outside a search a hit shows nothing", r === l);
    const c = page({ reduce: true }), k = c.make("searching", 120); k.hit(2);
    T.check("with reduced motion they are lit at once", big(c.last()) === 2 && quietPage(c.count(2)), big(c.last()));
    k.hit(1e9); T.check("any number of them is drawn at once, eight at most a call", big(c.last()) <= 10);
  })();
  (() => {
    const travel = cps => { const p = page(), f = p.make("writing", 120); p.run(1); if (cps !== undefined) f.rate(cps); p.run(4); return { p, f, ink: p.last().dots.length }; };
    const none = travel(0); T.check("no characters: the pen rests and asks for nothing", quietPage(none.p.count(5)));
    none.f.rate(40); T.check("more characters: it goes on", none.p.count(1).pictures > 20);
    // the paper runs to the left under the pen: how fast, in steps a second
    const pace = cps => { const m = film("writing"); if (cps !== undefined) m.f.rate(cps); m.skip(200);
      let a = m.next(), way = 0;
      for (let k = 0; k < 320; k++) { const b = m.next();
        const v = b.map((d, i) => (d.ink > .5 && a[i].ink > .5 && d.y < 10.9 ? a[i].x - d.x : null)).filter(d => d !== null).sort((x, y) => x - y);
        way += v[v.length >> 1]; a = b; }
      return way / 320 / STEP; };
    const v = [5, 20, 80, 200, undefined].map(pace), said = v.map(x => x.toFixed(2)).join(" ");
    T.check("faster text, faster pen", v[1] > v[0] * 2 && v[2] > v[1] * 1.7 && v[3] > v[2] * 1.25, said);
    T.check("no text is too fast to read as writing, and a new pen has a calm pace", v[3] < 6 && v[4] > v[1] && v[4] < v[3], said);
    const p = page(), f = p.make("thinking"); p.run(1); f.rate(0); p.run(1);
    T.check("rate() stops nothing but the pen", p.count(1).pictures > 20);
    f.set("writing"); p.run(1.5); T.check("and a new state starts at its own pace", p.count(1).pictures > 20);
  })();

  (() => {                                                  // near() and tap(): the hand, on the empty page only
    const m = film("home"), n = film("home"); [m, n].forEach(x => x.skip(80));
    m.f.near(65, 65); const a = m.skip(60), b = n.skip(60), by = pic => pic.filter(d => Math.hypot(d.x - 6.5, d.y - 6.5) < 1.3).length;
    T.check("the pointer parts the dots under it", by(a) < by(b) * .8, by(a) + " " + by(b));
    m.f.near(); T.check("and they close again when it left", Math.abs(by(m.skip(200)) - by(n.skip(200))) <= 3);
    const [q, u] = [1, 0].map(hand => { const x = film("home"); x.skip(80); if (hand) x.f.near(65, 65); x.skip(60); x.f.set("reading"); x.skip(200); x.f.set("home"); return by(x.skip(200)); });
    T.check("a hand that was there before the work leaves no hole after it", q === u, q + " " + u);
    const ring = pic => pic.reduce((s, d) => s + d.ink, 0); n.f.tap();
    T.check("a key sends a ring out", ring(n.skip(40)) > ring(m.skip(40)) + 10);
    const p = page(), f = p.make("searching", 120); p.run(1); const was = p.frames; f.tap().near(60, 60);
    T.check("neither shows anything while it works", p.frames - was <= 1 && !p.last().dots.some(d => d.r > .27 * 240 / 13 * 1.01 && d.colour.indexOf(rgb(DARK.iris)) === 5));
  })();

  console.log("reduced motion and theme");
  STATES.forEach(s => {
    const p = page({ reduce: true }), f = p.make("idle"); f.set(s);
    const q = page({ reduce: true }); q.make(s);
    T.check(s + ": one still pose, no frame", quietPage(p.count(5)) && p.frames === 0 && look(p.last()) === look(q.last()));
  });
  (() => {
    const p = page(), f = p.make("thinking"); p.run(1);
    p.root("data-reduce", ""); T.check("the in-app switch stills it at once", (p.run(.1), quietPage(p.count(5))));
    p.root("data-reduce", null); T.check("and lets it go again", p.count(1).pictures > 20);
    p.os(true); p.run(.1); T.check("so does the system setting", quietPage(p.count(5)));
    p.os(false); T.check("and back", p.count(1).pictures > 20);
    T.check("it watches data-theme and data-reduce only", p.watched.slice().sort().join() === "data-reduce,data-theme");
    f.set("done"); p.run(2); Object.assign(p.css, LIGHT); const n = p.pictures.length; p.root("data-theme", "light");
    T.check("a still figure is drawn again in the new palette", p.pictures.length === n + 1 && hues(p.last()).has(rgb(LIGHT.muted)) && quietPage(p.count(3)));
    p.css = {}; p.root("data-theme", "dark"); T.check("without tokens it is grey, not broken", hues(p.last()).has("128,128,128"));
  })();

  console.log("wrong input");
  const odd = [undefined, null, NaN, Infinity, -1, 0, "", "x", "constructor", "__proto__", {}, [], true, () => 1, { toString() { throw new Error("no"); } }];
  let threw = "", bare = "";
  odd.forEach(v => {
    const p = page();
    try {
      [v, p.box()].forEach(el => [v, { size: v }, { state: v }, { size: v, state: "searching" }].forEach(o => {
        const f = p.F.create(el, o); p.see(true);
        ["set", "hit", "rate", "near", "tap", "still", "destroy"].forEach(k => { if (f[k](v, v) !== f) bare = k; });
      }));
      ["searching", "writing", "home"].forEach(s => { const f = p.make(s); p.run(.3); f.hit(v).rate(v).near(v, v).tap(v).set(v).rate(v).hit(v); p.run(1); f.set(s).rate(v).hit(v); p.run(1);
        if (p.last().dots.some(d => !isFinite(d.x + d.y + d.r))) threw = threw || "NaN after " + String(v); });
    } catch (e) { threw = threw || e.message; }
  });
  T.check("never throws, always answers itself, never draws a NaN", !threw && !bare, threw + bare);
  ["matchMedia", "MutationObserver", "IntersectionObserver", "requestAnimationFrame", "getComputedStyle", "performance"].forEach(k => {
    let ok = true; try { const p = page({ lacks: [k] }); const f = p.F.create(p.box(), { state: "thinking" }); f.set("done").hit(1).rate(2).still().destroy(); } catch (e) { ok = false; }
    T.check("a page without " + k + " keeps working", ok);
  });
  (() => { let ok = true; try { const p = page({ noContext: true }); p.F.create(p.box()).set("reading").destroy(); } catch (e) { ok = false; } T.check("a page without canvas keeps working", ok); })();
  T.done();
})();
