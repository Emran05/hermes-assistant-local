/* aux_figure.js — what the assistant is doing, drawn with a few hundred fine dots.
 *
 *   const f = HermesFigure.create(el, { size: 44, state: "idle" });
 *   f.set("searching")   one of HermesFigure.states; any other word: "thinking"
 *   f.hit(n)             n results came back: each lights a point of the globe, 8
 *                        at most; a set() right after waits until they were seen
 *   f.rate(cps)          characters a second while it writes; 0 rests the pen
 *   f.near(x, y)         the pointer over the empty page, in the window's own
 *                        pixels; nothing = it left. f.tap(): a key was pressed
 *   f.still()            settle into the state's still pose until the next set()
 *   f.destroy()
 *
 * The motion shows the KIND of work, never how far it is; only hit() and rate()
 * are facts, and the page has to know them. Colours are the page's tokens.
 * Reduced motion: a still pose. No frame is asked for while still, hidden, off
 * screen, removed or destroyed.
 *
 * A state only says where the places of its sign are at second t; springs take the
 * dots there. So nothing starts at once, and a change is new places for the same dots.
 */
(function () {
"use strict";
if (typeof document === "undefined" || window.HermesFigure) return;
const D = document, HTML = D.documentElement;

const HALF = 6.5;  // 13 steps across; x and y count from the middle
const REST = 40;  // seconds without a hand until the empty page rests
const SETTLE = 1.8;  // and until the last dot of a change stands
const STATES = Object.create(null), COLOUR = {};
let quiet, figures = [];

const { PI, sin, cos, abs, exp, floor, ceil, round, min, max, hypot, sqrt } = Math, TAU = PI*2;
const unit = v => max(0, min(1, v));
const ease = v => { v = unit(v); return v*v*v*(10 - v*(15 - 6*v)); };  // as a hand moves
const wrap = (v, m) => v - floor(v/m)*m;
const near = (d, w) => exp(-d*d/w/w);
const bump = (t, a, b, up, down = up) => ease((t - a)/up) - ease((t - b)/down);
const mix = (a, b, k) => a + (b - a)*k;
const hash = n => wrap(sin(n*127.1 + 3.7)*43758.5, 1);  // chance, but always the same

// beats of about T seconds, no two alike: [which one, how far in it]
const beat = (t, T) => {
  const p = (t /= T) + .1*sin(t*2.3) + .08*sin(t*1.31 + 2) - .07, k = floor(p);
  return [k, p - k];
};

// ---- building a sign: each helper adds places to pic ----
let pic, gap, seed;  // gap = from dot to dot: 4.2 px at a size of 152, 1.4 at 16
const rnd = () => hash(++seed);
const tiny = () => gap > .75;  // under 30 px
const place = (x, y, r, part, u = 0) => pic.push({ x, y, r, part, u, i: pic.length });
const curve = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i/n, i));
// sizes: most a little under 1, a few far over it; less so where that would blot
const mixed = w => { if (tiny()) w *= .6; return 1 - w + 2.3*w*rnd()**1.3; };

// A stroke: heavy dots along its middle, fine ones beside them and at its ends
const stroke = (pts, part, wide = .8, thick = 1) => {
  const n = pts.length - 1, way = [0], apart = ([x, y], [X, Y]) => hypot(X - x, Y - y);
  for (let i = 0; i < n; i++) way.push(way[i] + apart(pts[i], pts[i + 1]));
  const long = way[n], side = round(wide/2/gap), closed = apart(pts[0], pts[n]) < .01;
  for (let row = -side; row <= side; row++) {
    const out = side && row/side, many = max(2, round(long/gap/(1 + .3*abs(out)))) + !closed;
    for (let i = 0, k = 0; i < many; i++) {
      const slip = row && .5*(row & 1) + (rnd() - .5)*.7, s = unit((i + slip)/(many - !closed))*long;
      while (k < n - 1 && way[k + 1] < s) k++;
      const l = way[k + 1] - way[k], f = (s - way[k])/l, off = out*wide/l*(.31 + .25*rnd());
      const [x, y] = pts[k], [X, Y] = pts[k + 1];
      const end = closed ? 1 : .72 + .28*unit(min(s, long - s)/gap/2.5);
      const r = gap*thick*end*(.43 - .24*abs(out))*(mixed(.22) + .13*sin(s*1.7 + row));
      place(mix(x, X, f) - (Y - y)*off, mix(y, Y, f) + (X - x)*off, r, part, s/long);
    }
  }
};
const arc = (r, a, b) => curve(40, k => [r*sin(mix(a, b, k)), -r*cos(mix(a, b, k))]);
const box = (x, y, w, h, part) => {
  const W = w - 1, H = h - 1, way = [[1, 0], [W, 0], [w, 1], [w, H], [W, h], [1, h], [0, H], [0, 1], [1, 0]];
  stroke(way.map(([a, b]) => [x + a, y + b]), part);
};

// seed i of a sunflower: as even as a grid, but in no rows
const seedAt = (i, step) => { const r = step*sqrt(i + .5), a = i*2.39996; return [r*cos(a), r*sin(a), r]; };
const ball = (r, part = 0, x = 0, y = 0) => {
  const g = gap*(r > 2 ? 1.27 : 1), n = round(PI*r*r/g/g/.87);
  for (let i = 0; i < n; i++) {
    const [dx, dy, u] = seedAt(i, r/sqrt(n));
    place(x + dx, y + dy, g*.4*mixed(.36), part, u);
  }
};
// A full shape, convex, its corners clockwise: heavy inside, fine at its edge. Seeds
// that lie on the edge move in, for a clean cut
const fill = (part, ...poly) => {
  const solid = tiny(), low = gap*.24, edge = solid ? 0 : gap*.2, loose = () => (rnd() - .5)*1.5*edge;
  for (let i = 0; i < 1700; i++) {
    let [x, y] = seedAt(i, gap*(solid ? .4 : .5)), deep = 99;
    x += loose(); y += loose();
    poly.forEach(([a, b], k) => {
      const [c, d] = poly[(k + 1)%poly.length], l = hypot(c - a, d - b), nx = (b - d)/l, ny = (c - a)/l;
      const v = (x - a)*nx + (y - b)*ny;
      if (v > -edge && v < low) { x += nx*(low - v); y += ny*(low - v); }
      deep = min(deep, v > -edge ? max(v, low) : v);
    });
    if (deep > 0) place(x, y, gap*(solid ? .43 : .25 + .21*unit(deep/gap))*mixed(.24), part);
  }
};

// ---- the states ----
// move(t, me) gives what turns a place d into o: x, y, r its radius, a opacity, c how
// far it is lit. still = the second to show when nothing may move, 0 = it never does;
// live = how much it breathes
const state = (name, still, build, move, tone = "muted", live = still && 1) => {
  STATES[name] = { still, build, move, tone, live, pics: {} };
};
const light = (o, w, grow = .5) => { o.r *= 1 + grow*w; o.a += (1 - o.a)*w; o.c = max(o.c, w); };

// the swells of the empty page run, much fainter, through every sign at work
const breathe = (o, { x, y }, t, live) => {
  const s = .5*sin(x*.55 + t*1.1 + 1.4*sin(y*.4 - t*.37)) + .4*sin(y*.62 - t*.83 + x*.25);
  o.r *= 1 + .26*live*s;
  o.x += .07*live*cos(t*.9 + y*.7 + s); o.y += .07*live*sin(t*.77 + x*.6 - s);
};

state("idle", 0, () => ball(4.6), () => (o, d) => { o.r *= 1.1 - d.u*.11; }, "faint");

// the empty page: slow swells, a drifting light; the pointer parts it, a key rings
state("home", 2, () => ball(5.9), (t, { aim, tap }) => {
  const X = 3.1*sin(t*.546), Y = 2.7*cos(t*.42), since = t - tap;
  return (o, { x, y, u }) => {
    const s = unit(.5 + .34*sin(x*.62 + t*.74 + 1.5*sin(y*.42 - t*.31)) + .24*sin(y*.7 - t*.53 + x*.2));
    const lit = near(hypot(x - X, y - Y), 2.3);
    o.r *= .32 + .72*s*s + .22*lit; o.a = .36 + .5*s; o.c = lit*(.35 + .65*s);
    o.x += .3*cos(t*.5 + y*.6); o.y += .3*sin(t*.6 + x*.6);
    if (aim.k > .01) {
      const dx = o.x - aim.x, dy = o.y - aim.y, w = near(hypot(dx, dy), 2.5)*aim.k;
      o.x += dx*w*.42; o.y += dy*w*.42; light(o, w, .9);
    }
    if (since < 1.6) light(o, near(u - since*5.2, .9)*(1 - since/1.6), 1);
  };
}, "muted", 0);

// the model loads: a faint ring runs out, then a rest
state("starting", .9, () => ball(5.8), t => {
  const f = beat(t, 2.6)[1], at = 7.4 - 8*(1 - unit(f*1.35))**2;
  return (o, d) => { o.r *= .58; o.a = .38; light(o, near(d.u - at, 1.3)*ease(f*7)*.65, 1.2); };
});

// a thought gathers dots, stays, goes elsewhere
state("thinking", .9, () => ball(5.9), t => {
  const [k, f] = beat(t, 1.35), on = at => mix(at(k), at(k + 1), ease(f*1.5));
  const a = on(k => 2.3*k + 1.6*hash(k)), r = on(k => 1.7 + 1.5*hash(k + 40));
  return (o, d) => {
    const x = d.x - r*cos(a), y = d.y - r*sin(a), w = near(hypot(x, y), 2.6);
    o.r *= .55; o.a = .55; light(o, w, .9); o.x -= x*w*.13; o.y -= y*w*.13;
  };
});

// a globe is looked over; part 1 lies on it: x its meridian, y how high; me.hits = when
// which point was lit
const turned = t => .34*t + .11*sin(t*1.7) + .05*sin(t*2.9 + 1);  // it surges and coasts
state("searching", 1.05, () => {
  stroke(arc(5.85, 0, TAU), 0);
  const g = gap*1.25, dot = (x, y, r) => place(x, y, gap*(r + .2*rnd()**1.3), 1);
  for (let k = 0; k < 7; k++) curve(round(13.8/g), f => dot(k/7*TAU, (f - .5)*2.7, .27));
  for (const y of [-.62, 0, .62]) curve(round(27*cos(y)/g), f => dot(f*TAU, y, .18));
}, (t, me) => {
  const [k, f] = beat(t, 1.9), scan = (k & 1 ? -6.6 : 6.6)*(2*ease(f*1.35) - 1), turn = turned(t);
  return (o, { x, y, i, part }) => {
    if (part) {
      const front = cos(x + turn), on = i in me.hits ? ease((me.at - me.hits[i])*4)*ease(front*5) : 0;
      x = 5.35*sin(x + turn)*cos(y); y = 5.35*sin(y);
      o.a = .1 + .8*ease(front*1.6 + .15); o.r = o.r*(.62 + .45*unit(front)) + .28*on; light(o, on, 0);
    }
    light(o, near(y - scan, .95)*o.a*.85, .5 - .5*o.c);
    o.x = x*.97 + y*.24; o.y = y*.97 - x*.24;
  };
});

// the eye jumps from word to word, the page rolls up; ink = how much of a word is here,
// in each of 23 lines
state("reading", 1.1, () => {
  for (let j = 0; j < 6; j++) stroke([[-5.6, 0], [5.7, 0]], j);
  for (const d of pic) d.ink = curve(22, (_, k) => {
    const x = d.x + 5.6, word = abs(sin(k*2 + x*(.7 + .4*hash(k)) + .5*sin(x*1.3))) - .3;
    return word > 0 && x < 11.4 - 3.4*hash(k + 9)**2 ? .7 + min(.3, word) : 0;
  });
}, t => {
  const [k, f] = beat(t, 2.1), up = k + ease((f - .8)*5), on = 1 - ease((f - .74)/.08);
  let eye = -7.5;
  for (let i = 0; i < 4; i++) eye += (2.7 + 1.2*hash(k*5 + i))*ease((f - .13 - .165*i - .05*hash(k + i*7))/.085);
  return (o, d) => {
    const n = d.part + 6*ceil((up - 2.6 - d.part)/6), y = (n - up)*2.3;  // n = its line in the text
    const read = n < k ? 1 : n > k ? 0 : max(1 - on, ease((eye - d.x)*.6 + .4));
    o.r *= d.ink[wrap(n, 23)]; o.a = (.38 + .5*read)*ease((6.4 - abs(y))/1.3); o.y += y;
    if (n === k) light(o, near(d.x - eye, 1.25)*on, .45);
  };
});

// a push runs to the point of the prompt, the caret answers
state("running", .55, () => {
  stroke([[-5.6, -5], [-.1, -.4], [-5.6, 4.2]], 0, 2); stroke([[1.1, 4.5], [5.9, 4.5]], 1, 1.3);
}, t => {
  const f = beat(t, 1.55)[1], push = 2*ease((f - .37)/.63) - .5;
  return (o, d) => {
    if (d.part) { o.c = 1; o.a = 1 - .9*bump(f - d.u*.07, .45, .8, .16, .1); return; }
    const w = near(1 - abs(d.u*2 - 1) - push, .32);
    light(o, w*.55); o.x += w*.4;
  };
});

// a folder opens, a sheet comes up; part 1 its front, 2 the sheet
state("files", 1.7, () => {
  stroke([[-6, 4.6], [-6, -3.7], [-5.5, -4.2], [-2.3, -4.2], [-1.1, -3], [3.5, -3], [4, -2.5], [4, 1.4]], 0);
  box(-6, 0, 10, 5.2, 1);
  for (const y of [0, 1.75, 3.5]) stroke([[-4.2, y], [2 - y%3.5, y]], 2);
}, t => {
  const F = beat(t, 3.8)[1];
  return (o, { x, y, part }) => {
    const f = F - part*y*.006, open = bump(f, .03, .76, .16, .15), up = bump(f, .12, .58, .21, .25);
    const tilt = open*(1 - y/5.2);
    if (part === 1) { o.x += tilt*2; o.y += tilt*1.7; }
    else if (part) { o.y += 1.7 - up*7.1; o.c = 1; o.a = ease((1.1 - o.y)*1.4); }
    else if (y > -.3) o.a = open;
    else if (y < -2 && abs(x + 1.1) < 3.6) o.a = 1 - ease(up*2 - .5);  // behind the sheet
  };
});

// a pencil writes a line, with a stop for a thought; part 1 the line, 2 the point
const wave = x => .3*sin(x*3.3) + .16*sin(x*5.1 + 1);
state("editing", 1.9, () => {
  const at = (a, b) => [a*.5 + b*.87 - 5.4, 4.6 - a*.87 + b*.5];  // a along the pencil, b across
  stroke(curve(60, k => [7.4*k - 5.4, 5.1 + wave(7.4*k)]), 1, .3);
  if (tiny()) {
    place(...at(.3, 0), .42, 2); place(...at(1.4, 0), .6, 2);
    for (const a of [2.7, 3.7, 4.7, 5.7, 6.7, 8.9]) for (const b of [-.58, .58]) place(...at(a, b), .62, 0);
  } else {
    fill(2, at(0, 0), at(2.3, -1.2), at(2.3, 1.2));
    for (const [a, b] of [[2.5, 7.6], [8.2, 9.8]]) fill(0, at(a, -1.2), at(b, -1.2), at(b, 1.2), at(a, 1.2));
  }
}, t => {
  const [k, F] = beat(t, 3.6), far = 4.6 + 1.5*hash(k), cut = .35 + .25*hash(k + 9);
  const pen = f => far*mix(ease((f - .36)/.29), ease((f - .03)/.27), cut), tip = pen(F) - 5.4;
  return (o, d) => {
    if (d.part === 1) {
      const x = tip - d.x;
      o.a = ease(x*2 + .6)*(1 - ease((F - .76 - .02*d.x)*10)); o.c = near(max(0, x), 2.6);
      return;
    }
    const f = F - (5 - d.y)*.0022, x = pen(f), back = ease((f - .73)/.22);  // its far end follows
    o.x += x - far*back; o.y += .5 + wave(x)*(1 - back) - 1.5*bump(f, .69, .87, .1, .11);
    if (d.part) o.c = unit(d.y - 3);
  };
});

// a pointer goes over a screen, and clicks
state("screen", .9, () => {
  box(-5.9, -5.2, 11.8, 8.8, 0); stroke([[-2.4, 5.4], [2.4, 5.4]], 0);
  fill(1, [0, 0], [3.8, 3.6], [0, 5.1]); fill(1, [1, 4.3], [2.1, 3.8], [3.1, 5.7], [2, 6.2]);
}, t => {
  const [k, f] = beat(t, 1.7), press = bump(f, .63, .76, .15, .17);
  const X = k => (k & 1 ? .2 : -4.3) + 2.2*hash(k), Y = k => 1.7*hash(k + 60) - 4.3;
  return (o, d) => {
    if (!d.part) return;
    const e = ease((f - .08 - d.y*.006)/.46), s = 1 - .2*press;
    o.x = d.x*s + mix(X(k), X(k + 1), e); o.y = d.y*s + mix(Y(k), Y(k + 1), e) - .5*sin(PI*e); o.c = 1;
  };
});

// a clock is turned back in pulls; part = how far one pull moves a hand
state("memory", 1.2, () => {
  stroke(arc(5.6, -.93, 4.75), 0); stroke([[-5.8, -5.7], [-5.8, -2.4], [-2.5, -2.4]], 0);
  stroke([[0, 0], [3.9, 0]], 2.1, .7); stroke([[0, 0], [2.6, 0]], .175, .7);
}, t => {
  const [k, f] = beat(t, 1.6), pull = k => k + .25*sin(k*2.4);
  return (o, { x, y, part }) => {
    if (!part) return;
    const long = part > 1, a = 2.6 - 1.6*long - part*mix(pull(k), pull(k + 1), ease((f - x*.01)*1.45));
    o.x = x*sin(a) + y*cos(a); o.y = y*sin(a) - x*cos(a); o.c = long ? 1 : .35;
  };
});

// a book; its leaf (part 1) turns on, now and then back, or lifts and falls again
const page = (x, soft) => 1.9 + 1.05*sin(PI*min(1, hypot(x, soft)/6));  // it bulges
state("skill", 1, () => {
  for (const y of [0, 7]) stroke(curve(24, k => [11.6*k - 5.8, y - page(11.6*k - 5.8, .5)]), 0);
  for (const x of [-5.8, 0, 5.8]) stroke([[x, -page(x, .5)], [x, 7 - page(x, .5)]], 0);
  if (!tiny()) for (const x of [-4.6, 1.3]) for (const y of [-1, .6, 2.2]) stroke([[x, y], [x + 3, y]], 0, 0, .6);
  stroke([[0, 0], [5.6, 0], [5.6, 7]], 1);
}, t => {
  const [k, f] = beat(t, 2.7), way = hash(k*3 + 7), peeks = way > .8, side = way > .56 && way < .9 ? -1 : 1;
  const long = .5 + .1*hash(k + 30), stiff = .014 + .02*hash(k + 50), bend = [[0, 0]];
  const lift = f => peeks ? .42*bump(f, 0, .36, .34, .3) : ease(f/long), down = .05 + (peeks ? .66 : long) + 5*stiff;
  for (let i = 0; i < 6; i++) {
    const a = PI*lift(f - .05 - stiff*i), [x, y] = bend[i];
    bend.push([x + .95*cos(a), y - .5*sin(a)]);
  }
  return (o, d) => {
    if (!d.part) return;
    const u = d.x*1.07, i = min(5, floor(u)), [x, y] = bend[i], [X, Y] = bend[i + 1];
    o.x = side*mix(x, X, u - i); o.y = d.y + mix(y, Y, u - i) - page(o.x, 1.4);
    o.c = 1; o.a = ease(f*9)*(1 - ease((f - down)*9));
  };
});

// work is handed to three; part 0 who gives, 1 to 3 who takes, 4 to 6 the ways
state("delegating", .8, () => {
  ball(1.45, 0, -4.7);
  for (let j = 1; j < 4; j++) {
    const y = j*4.5 - 9;
    ball(1.35, j, 4.7, y); stroke(curve(20, k => [5.5*k - 2.7, y*ease(k*.95 + .03)]), j + 3, .4, .62);
  }
}, t => {
  const jobs = [0, 1].map(n => {
    const [k, f] = beat(t + n*.83, 1.66);  // to whom, seconds since
    return [1 + (k*2 + n + (k%5 > 2))%3, f*1.66];
  });
  return (o, { part, u }) => {
    o.a = [1, .8, .5][ceil(part/3)];
    for (const [to, T] of jobs) {
      if (!part) o.r *= 1 + .2*near(T - .12, .16);
      else if (part === to) light(o, bump(T, .72, 1.05, .16, .55), .2);
      else if (part === to + 3) light(o, near(u + .15 - 1.25*ease(T/.95), .13), 1.4);
    }
  };
});

// it asks, someone else answers; part 0 and 4 the bubbles, the rest their points
state("claude", 2.9, () => {
  const says = (x, y, tail, part) => {
    box(x, y, 8, 4.4, part); stroke([[tail, y + 4.7], [tail*1.1, y + 6.1]], part, .5);
    for (let i = 1; i < 4; i++) ball(.66, part + i, x - .4 + i*2.2, y + 2.2);
  };
  says(-5.9, -5.9, -4.5, 0); says(-2.1, .2, 4.5, 4);
}, t => {
  const [k, f] = beat(t, 4.2), T = f*4.2;
  return (o, { part }) => {
    const i = part%4, s = T - (part > 4 ? 1.85 : .2) - i*(.2 + .07*hash(k + i)), on = bump(s, 0, 1.4, .22, .5);
    if (i) { o.r *= .6 + .6*on; o.a = .4 + .6*on; o.c = on; o.y -= .5*bump(s, .02, .17, .15, .2); }
    else if (part) o.c = bump(T, 1.5, 3.5, .6);
  };
});

// A pen writes, the paper moves left; t = the ink that has flowed. pic.roll = a text of
// 29 letters, a dot of it [x, y, r, when]: strokes down press, tall ones take no longer
// than small ones. A dot that left comes back at the pen
state("writing", 3.4, () => {
  const roll = pic.roll = [];
  for (let i = 0, px = 0, py = 0, left = 0; i < 5800; i++) {
    const w = i/200, k = floor(w), a = w*TAU, gone = k%5 > 3;  // gone = between words
    const tall = hash(k + 11) > .62 ? 1 : .46 + .14*hash(k);
    const y = gone ? .25*sin(a/2) : (cos(a) - 1)*tall*3.4, x = w*2.3 + (gone ? 0 : (.6 + .4*tall)*sin(a) - y*.26);
    const step = hypot(x - px, y - py);
    left -= step;
    if (left < 0) { roll.push([x, y, gap*(.25 + .24*unit(.5 + (y - py)/step*.75))*mixed(.2), w]); left += gap*.85; }
    px = x; py = y;
  }
  const n = ceil(roll.length*.2);
  for (let i = 0; i < n; i++) place(0, 0, gap*.4, n);
  stroke([[-5.9, 4.7], [5.9, 4.7]], 0, 0, .5);
}, (t, { pic: { roll } }) => {
  const n = roll.length, pen = t*1.12 + .05*sin(t*7.1) + .06*sin(t*3.3) + 3;
  const head = floor(pen/29)*n + roll.filter(p => p[3] < pen%29).length;
  return (o, { part, i }) => {
    if (!part) { o.a = .45; return; }
    const j = i + part*floor((head - 1 - i)/part), [x, y, r, w] = roll[wrap(j, n)], age = pen - w - floor(j/n)*29;
    o.x = x + 2.6 - (w + age)*2.3; o.y = y + 3.2; o.r = r;
    o.a = ease(age*14)*ease((o.x + 6.2)*.55); o.c = near(age, .75);
  };
}, "muted", .4);

// the owner is asked: the loudest, and the quickest to come. No work goes on: a few
// breaths, then it stands
state("waiting", 0, () => {
  stroke(arc(5.6, 0, TAU), 0, 1.1, 1.25);
  if (tiny()) { stroke([[0, -3.1], [0, .6]], 1, 0, 2); place(0, 3.1, gap*.8, 1); }
  else { fill(1, [-1.5, -3.6], [1.5, -3.6], [1, 1], [-1, 1]); ball(1.3, 1, 0, 3); }
}, t => {
  const b = [1.5, 5.2, 10.4, 17.5].reduce((b, at) => b + bump(t, at, at + .9, 1, 1.5), 0);
  return (o, d) => { const k = 1 + b*(d.part ? .09 : .03); o.x *= k; o.y *= k; };
}, "warn");
STATES.waiting.ends = 20.2;

state("done", 0, () => stroke([[-5, .7], [-1.7, 4], [5.2, -3.9]], 0, 2.1));
state("stopped", 0, () => fill(0, [-3.5, -3.5], [3.5, -3.5], [3.5, 3.5], [-3.5, 3.5]), 0, "faint");
state("failed", 0, () => { for (const s of [4, -4]) stroke([[-s, -4], [s, 4]], 0, 2.1); }, 0, "bad");

// Which dot goes where: both clouds are halved, half goes to half, and so on: neighbours
// stay together. The shorter list repeats: a dot divides, or some join
function pair(dots, goals) {
  const n = max(dots.length, goals.length), out = [];
  const list = p => curve(n - 1, (_, i) => p[floor(i*p.length/n)]);
  const cut = (a, b, k, l) => {
    if (a.length < 2) return out.push([a[0], b[0]]);
    const by = (p, q) => p[k] - q[k], h = a.length >> 1;
    a.sort(by); b.sort(by);
    cut(a.slice(0, h), b.slice(0, h), l, k); cut(a.slice(h), b.slice(h), l, k);
  };
  cut(list(dots), list(goals), "y", "x");
  return out;
}

// ---- the page ----
const now = () => performance.now()/1000;
const reduced = () => quiet.matches || HTML.hasAttribute("data-reduce");
function tell() {
  const css = getComputedStyle(HTML);
  for (const k of "muted faint iris warn bad".split(" ")) {
    const m = /^#(..)(..)(..)$/.exec(css.getPropertyValue("--" + k).trim()) || [0, 80, 80, 80];
    COLOUR[k] = m.slice(1).map(h => parseInt(h, 16));
  }
  figures.forEach(told => told());
}
function listen() {
  quiet = matchMedia("(prefers-reduced-motion: reduce)");
  for (const q of [quiet, matchMedia("(prefers-color-scheme: dark)")]) q.addEventListener("change", tell);
  D.addEventListener("visibilitychange", tell);
  new MutationObserver(tell).observe(HTML, { attributeFilter: ["data-theme", "data-reduce"] });
  tell();
}

const LIT = 8, SEE = 17;  // shades: dots of one are one path, so hundreds are cheap

function figure(el, opts) {
  if (!quiet) listen();
  const size = opts.size > 0 ? opts.size : 44, canvas = D.createElement("canvas"), g = canvas.getContext("2d");
  const o = {}, aim = { x: 0, y: 0, k: 0 }, shades = curve((LIT + 1)*SEE, () => []);
  // me = the state shown; at = the second drawn last; ink = the clock of the empty page
  // and the pen, its pace can go down to rest
  let dots = [], me = {}, at = now(), goal = aim, ink = 0, pace = 1.4, want = 1.4, awake = at;
  let linger = 0, calm = reduced(), rest, next, last, tone, seen, frame;

  const held = () => calm || rest, inked = () => me.name === "home" || me.name === "writing";
  const clock = () => held() ? me.still : inked() ? ink : at - me.born;
  function aimer() {
    const t = clock(), move = me.move && me.move(t, me);
    return ({ d, spare }) => {  // where a dot has to be now
      o.x = d.x; o.y = d.y; o.r = d.r; o.a = 1; o.c = 0;
      if (move) move(o, d);
      if (me.live) breathe(o, d, t, me.live);
      const m = HALF - .1 - o.r;  // unseen lines of a page lie past the edge
      o.x = max(-m, min(m, o.x)); o.y = max(-m, min(m, o.y));
      if (spare) o.r = 0;
      return o;
    };
  }
  // a dot: its place x, y, speed u, v, target X, Y; k from 0, it sets out, to 1, it is
  // there and only follows
  const put = p => Object.assign(p, o, { X: o.x, Y: o.y, u: 0, v: 0, k: 1 });
  const dye = () => { tone = [...COLOUR[me.tone]]; };
  function land() { const to = aimer(); for (const p of dots) { to(p); put(p); } dye(); }

  // new places for the dots; those near the light leave first, a mark is set down as by
  // hand. Several dots on one place look like one
  function begin(name) {
    const s = STATES[name];
    if (me.name !== name) {
      if (!s.pics[size]) { gap = 14/size + .27; s.pics[size] = pic = []; seed = 0; s.build(); }
      ink = aim.k = 0; goal = aim; me = { ...s, name, aim, pic: s.pics[size], hits: {}, tap: -9 };
    }
    me.born = me.at = at;
    const to = aimer(), goals = me.pic.map(d => ({ ...to({ d }), d })), took = new Set();
    dots = dots.filter(p => p.r > .01 && p.a > .03);
    if (!dots.length) { dots = goals; me.born -= SETTLE; return land(); }
    const lit = dots.reduce((a, b) => b.c*b.r > a.c*a.r ? b : a);
    const pairs = pair(dots, goals), many = new Map();
    for (const [p] of pairs) many.set(p, (many.get(p) || 0) + 1);
    dots = pairs.map(([p, { d, x, y }]) => {
      const late = min(.16, hypot(p.x - lit.x, p.y - lit.y)*.013) + .05*hash(d.i) + (s.still ? 0 : d.u*.16);
      const a = 1 - (1 - p.a)**(1/many.get(p)), spare = took.size === took.add(d).size;
      return { ...p, a, d, X: x, Y: y, k: s.ends ? 0 : p.k*.1, spare, wait: s.ends ? 0 : late };
    });
  }

  function flow() {
    const to = now(), dt = to - at, by = v => 1 - exp(-dt*v);
    at = me.at = to;
    if (me.name === "home") want = at - awake < REST ? 1.4 : 0;
    if (dt > 1 || held() && at - me.born > SETTLE) return land();
    if (!(dt > 0)) return;
    for (const k in aim) aim[k] = mix(aim[k], goal[k], by(5));
    const v = want ? 5 : 2, part = by(v);  // it gains its pace, or comes to rest
    ink += want*dt + (pace - want)*part/v; pace = mix(pace, want, part);
    // steps of 1/240 s, so 30 pictures a second show what 120 do
    const target = aimer(), n = max(1, ceil(dt*240 - .1)), h = dt/n, firm = 1 - exp(-h*(me.ends ? 11 : 5.2));
    tone = tone.map((v, i) => mix(v, COLOUR[me.tone][i], by(12)));
    for (const p of dots) {
      target(p);
      if (abs(o.x - p.X) + abs(o.y - p.Y) > min(4, max(1.6, dt*96))) {  // a place used again elsewhere
        if (min(o.a, p.a) < .06) { put(p); p.a = 0; continue; }
        p.X = o.x; p.Y = o.y;
      }
      const U = (o.x - p.X)/dt, V = (o.y - p.Y)/dt, heavy = min(1, p.r*size/52), most = me.ends ? 23 : 21 - 8*heavy;
      for (let i = 0; i < n; i++) {
        p.wait -= h;
        if (p.wait < 0) p.k += (1 - p.k)*firm;
        const w = most*(.2 + .8*p.k), pull = w*w, drag = w*(1.44 + .2*heavy), free = 7*(1 - p.k);  // it swings aside
        const x = (p.X += U*h) - p.x, y = (p.Y += V*h) - p.y;
        p.u += (x*pull + (U - p.u)*drag + y*free)*h; p.v += (y*pull + (V - p.v)*drag - x*free)*h;
        p.x += p.u*h; p.y += p.v*h;
      }
      const e = by(6/(1.02 - p.k));
      p.r = mix(p.r, o.r, e); p.a = mix(p.a, o.a, e); p.c = mix(p.c, o.c, e);
    }
  }

  function draw() {
    flow();
    if (next && (at >= linger || held() || STATES[next].ends)) { begin(next); next = 0; if (calm) land(); }
    const px = round(size*max(2, devicePixelRatio)), k = px/HALF/2;
    if (canvas.width !== px) canvas.width = canvas.height = px;
    g.clearRect(0, 0, px, px);
    for (const p of dots) if (p.r*k > .15 && p.a > .03) {
      shades[round(unit(p.c)*LIT)*SEE + round(unit(p.a)*(SEE - 1))].push(p);
    }
    shades.forEach((list, i) => {
      if (!list.length) return;
      const rgb = tone.map((v, j) => round(mix(v, COLOUR.iris[j], floor(i/SEE)/LIT)));
      g.fillStyle = `rgba(${rgb},${i%SEE/(SEE - 1)})`;
      g.beginPath();
      for (const { x, y, r } of list) {
        g.moveTo((HALF + x + r)*k, (HALF + y)*k); g.arc((HALF + x)*k, (HALF + y)*k, r*k, 0, TAU);
      }
      g.fill(); list.length = 0;
    });
  }
  function ask() {
    if (seen && !D.hidden && !frame) frame = requestAnimationFrame(ms => {
      frame = 0;
      if (ms - last < 12) ask(); else { last = ms; show(); }  // a screen of 120
    });
  }
  function show() {
    draw();
    const age = at - me.born, works = !held() && (age < me.ends || me.still && (!inked() || want || pace > .02));
    if (canvas.isConnected && (next || works || !calm && age < SETTLE)) ask();
  }
  const doing = () => next || me.name;
  function go(name) { calm = reduced(); next = name; awake = now(); show(); }
  const told = () => { if (calm !== reduced()) return go(doing()); dye(); show(); };

  canvas.style.cssText = `display:block;width:${size}px;height:${size}px`;
  canvas.setAttribute("aria-hidden", "true");
  begin(STATES[opts.state] ? opts.state : "idle");
  el.appendChild(canvas); draw(); figures.push(told);
  const eye = new IntersectionObserver(e => { seen = e.pop().isIntersecting; if (seen) told(); });
  eye.observe(canvas);

  return {
    set(name) {
      if (!STATES[name]) name = "thinking";
      if (name === doing() && !rest) return;
      if (name !== doing()) pace = want = 1.4;
      rest = false; go(name);
    },
    hit(n = 1) {  // lights points on the side that is seen, far from one another
      if (doing() !== "searching" || !(n > 0)) return;
      draw();
      const { hits, pic } = me, free = pic.filter(d => d.part && cos(d.x + turned(clock()) + .25) > .55);
      const way = (a, b) => hypot(sin((a.x - b.x)/2)*2, a.y - b.y);
      const apart = d => min(9, ...Object.keys(hits).map(i => way(pic[i], d))) + hash(d.i)/9;
      for (let i = 0; i < min(n, 8); i++) {
        const best = free.reduce((a, b) => apart(b) > apart(a) ? b : a);
        hits[best.i] = held() ? -9 : at + i*.07; linger = at + .5 + i*.07;
      }
      if (held()) land();
      show();
    },
    rate(cps) { if (doing() === "writing" && cps >= 0) { draw(); want = 2.6/(1 + 80/cps); } show(); },
    near(x, y) {
      if (me.name !== "home") return;
      const b = canvas.getBoundingClientRect(), k = b.width/HALF/2, X = (x - b.x)/k - HALF, Y = (y - b.y)/k - HALF;
      goal = isFinite(X + Y) ? { x: X, y: Y, k: ease((15 - hypot(X, Y))/7) } : { ...aim, k: 0 };
      if (aim.k < .02) { aim.x = goal.x; aim.y = goal.y; }
      awake = now(); show();
    },
    tap() { if (ink - me.tap > .45) me.tap = ink; awake = now(); show(); },
    still() { rest = true; go(doing()); },
    destroy() {
      seen = 0; eye.disconnect(); cancelAnimationFrame(frame); canvas.remove();
      figures = figures.filter(f => f !== told);
    }
  };
}

// wrong input does nothing and never throws
function create(el, opts) {
  const api = { el };
  let does = {};
  try { does = figure(el, opts || {}); } catch (e) {}
  for (const k of "set hit rate near tap still destroy".split(" ")) {
    api[k] = (v, w) => { try { does[k](v, w); } catch (e) {} return api; };
  }
  return api;
}
window.HermesFigure = { create, states: Object.keys(STATES) };
})();
