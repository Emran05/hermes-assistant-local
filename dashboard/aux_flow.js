// aux_flow.js — how a reply comes onto the page while it is written:
// window.hermesFlow, for the chat (index.html streamJob) and Quick Ask.
//
// The page hears of new words a few times a second, a lump at a time.
//   open(el, o)  lets a lump out word by word, at the speed the words really
//                come: a small buffer, never more than LATE behind, whatever
//                it waits for: the end of a word, of a table's cell, or what a
//                sign means. Only the block that grows is rendered again and
//                laid over the old one, so what is already read, or selected,
//                keeps its very nodes.
//                New words fade in (CSS highlights: no node is made for it).
//   glide(o)     the end of the page moves down a line at a time; the page
//                follows it there, and the line under the words stands still.
//                A reader who goes up is let go: see held().
// It never holds back what is known to be over: end() and land() empty the
// buffer at once, and so do a hidden page, reduced motion and a box that is not
// on screen. No frame is asked for while there is nothing to do.
// The HTML is render()'s (aux_md.js, which escapes); after end() the element
// holds exactly that.
(function (root) {
  "use strict";
  const LATE = 450, AIM = 200, FADE = 280, WHOLE = 1200;   // ms · ms · ms · characters in one lump: not being written, but there
  const STEPS = 8, BOX = "li,tr,hr,pre,code,blockquote,details,.md-table,.md-task";
  const D = root.document, now = () => performance.now();
  const writers = new Set(), glides = new Set();
  let raf = 0;
  const run = () => { if (!raf) raf = requestAnimationFrame(tick); };
  function tick() {
    raf = 0;
    const t = now(); let more = false;
    for (const w of [...writers]) more = w.frame(t) || more;
    for (const g of glides) more = g.frame(t) || more;
    if (fadeStep(t) || more) run();
  }

  // ---- new words fade in ----
  // Each is a Range that goes from the faintest highlight to none.
  let levels = null; const fresh = new Set();
  function fadeInit() {
    levels = [];
    if (!root.CSS || !CSS.highlights || typeof Highlight !== "function") return;   // they are there at once then
    let css = "";
    for (let i = 0; i < STEPS; i++) {
      CSS.highlights.set("flow-" + i, levels[i] = new Highlight());
      const part = Math.round(100 * (1 - Math.pow(1 - (i + .5) / STEPS, 2)));
      css += "::highlight(flow-" + i + "){color:color-mix(in srgb,var(--flow-ink,var(--ink)) " + part + "%,transparent)}";
    }
    const s = D.createElement("style"); s.textContent = css + ".md :is(blockquote,del,.md-think){--flow-ink:var(--muted)}.err>.md{--flow-ink:var(--bad-ink)}";
    D.head.appendChild(s);
  }
  // the last n characters of el
  function fade(el, n, t) {
    if (!levels) fadeInit();
    if (!levels.length || n <= 0) return;
    let e = el; while (e.lastChild) e = e.lastChild;
    const w = D.createTreeWalker(el, 4); w.currentNode = e;
    if (e.nodeType !== 3) e = w.previousNode();
    const last = e; let first = e;
    for (; e && n > 0; e = w.previousNode()) { first = e; n -= e.length; }
    if (!last) return;
    const r = D.createRange(); r.setStart(first, Math.max(0, -n)); r.setEnd(last, last.length);
    fresh.add({ r, t, i: 0 }); levels[0].add(r); run();
  }
  function fadeStep(t) {
    for (const f of fresh) {
      const i = Math.max(f.i, Math.floor((t - f.t) / FADE * STEPS));
      if (i === f.i) continue;
      levels[f.i].delete(f.r);
      if (i < STEPS) levels[f.i = i].add(f.r); else fresh.delete(f);
    }
    return fresh.size > 0;
  }

  // ---- the new blocks are laid over the old ones ----
  // `from`: the first child that may change. Text that grew is added to its
  // own node, and only what is new is put in.
  function lay(old, neu, from, came) {
    let a = old.childNodes[from] || null, b = neu.firstChild;
    while (b) {
      const next = b.nextSibling;
      if (a && a.nodeName === b.nodeName) {
        if (a.nodeType === 3) {
          let k = 0; const x = a.data, y = b.data, n = Math.min(x.length, y.length);
          if (y.startsWith(x)) k = x.length; else while (k < n && x[k] === y[k]) k++;
          if (x !== y) a.replaceData(k, x.length - k, y.slice(k));
        } else if (!a.isEqualNode(b)) {
          for (const { name } of [...a.attributes]) if (!b.hasAttribute(name) && name !== "style") a.removeAttribute(name);
          for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
          lay(a, b, 0, came);
        }
        a = a.nextSibling;
      } else {
        const gone = a;
        old.insertBefore(b, a);
        if (gone) { a = gone.nextSibling; gone.remove(); } else if (came) came.push(b);
      }
      b = next;
    }
    while (a) { const n = a.nextSibling; a.remove(); a = n; }
  }
  // How much of `s` nothing that follows can change: up to the last paragraph,
  // heading, table or code that begins after an empty line. (A list goes on over
  // an empty line, and <think> may hold anything: those stay open.)
  function settled(s) {
    if (s.includes("<think")) return 0;
    let cut = 0, at = 0, blank = false, fence = null;
    for (const l of s.split("\n")) {
      if (fence) { if (fence.test(l)) fence = null; blank = false; }
      else {
        if (blank && /^(?:[^\s\-*+\d<]|\*\*)/.test(l)) cut = at;
        const m = /^\s*(`{3,}|~{3,})/.exec(l);
        if (m) fence = new RegExp("^\\s*" + m[1][0] + "{" + m[1].length + ",}\\s*$");
        blank = !l.trim();
      }
      at += l.length + 1;
    }
    return cut;
  }
  // The end of the last whole word before `n`; in a table, of the last whole
  // cell, or its columns would move with every word. What is known up to `due`
  // has waited LATE: then it is words in a cell too, and what there is of a word
  // that long in coming.
  const BLANK = /[\s\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]/, LONG = 32;
  const inCell = (s, i) => /^\s*\|.*(?:[^\s|]|\\\|)\s*$/.test(s.slice(s.lastIndexOf("\n", i - 1) + 1, i));
  function wordEnd(s, from, n, due) {
    const whole = i => i > from && /[\udc00-\udfff]/.test(s[i] || "") ? i - 1 : i;
    let at = from, w = n;
    if (/^\s*\|/.test(s.slice(s.lastIndexOf("\n", n - 1) + 1, n))) {
      for (let i = n; i > from; i--) if (s[i - 1] === "\n" || s[i - 1] === "|" && s[i - 2] !== "\\") { at = i; break; }
      if (!inCell(s, at)) {
        if (due <= at || !s.slice(at, due).trim()) return at;
        for (w = due; w < n && !BLANK.test(s[w - 1]); w++);            // its first words: the rest comes evenly
      }
    }
    while (w > at && !BLANK.test(s[w - 1])) w--;
    return Math.max(w, due) > at && w < due ? whole(due) : n - w > LONG ? whole(n) : w;
  }

  // o: {render(src) -> html, live(), around(fn): makes the change (and keeps the
  // reader's place), sel(el) -> puts a selection back}
  function open(el, o) {
    const md = root.hermesMd, box = D.createElement("template");
    let src = "", out = 0, pos = 0, due = 0;           // all that is known · drawn · let out · known for LATE
    let base = 0, kept = 0;                            // settled: characters of it, and children of el
    let came = [], speed = 0, grew = 0, last = 0, rest = 0, over = false;
    const html = s => { box.innerHTML = o.render(s); return box.content; };
    const seen = () => el.isConnected && el.getClientRects().length > 0;
    const live = () => !over && o.live() && seen();
    const tail = () => { let n = 0; for (let e = el.childNodes[kept]; e; e = e.nextSibling) n += e.textContent.length; return n; };
    function change(fn, soft) {
      const s = root.getSelection && getSelection(), at = s && [s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset];
      const back = o.sel(el), was = soft ? tail() : 0, boxes = [], t = now();
      fn(soft ? boxes : null);
      if (s && (s.anchorNode !== at[0] || s.anchorOffset !== at[1] || s.focusNode !== at[2] || s.focusOffset !== at[3])) back();
      if (!soft) return;
      fade(el, tail() - was, t);
      for (const b of boxes) if (b.nodeType === 1 && b.animate) for (const e of b.matches("ul,ol") ? b.children : b.matches(BOX) ? [b] : [])
        e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE, easing: "ease-out" });
    }
    // draw what is let out up to `n`; soft: what is new in it fades in
    // (what is known after `n` says what a sign before it is)
    function draw(n, soft) {
      const s = src.slice(base, n), cut = settled(s), t = now();
      out = n; pos = Math.max(pos, n);
      let add = 0;
      const all = D.createDocumentFragment();
      if (cut) { all.append(html(s.slice(0, cut))); add = all.childNodes.length; }
      all.append(html(md.draft(src.slice(base + cut), n - base - cut)));
      o.around(() => change(b => lay(el, all, kept, b), soft));
      base += cut; kept += add;
      rest = now() + Math.min(200, (now() - t) * 6);   // one very long block: fewer pictures, never a slow page
    }
    const w = {
      // the reply as far as it is known; whole: all of it is drawn now
      write(text, whole) {
        text = text.replace(/\r\n?/g, "\n");
        const t = now(), more = text.length - src.length;
        if (!text.startsWith(src.slice(0, out))) { base = kept = out = pos = due = 0; came = []; whole = true; }   // another text
        src = text;
        if (more > 0) {
          const s = more / Math.max(100, Math.min(1000, grew ? t - grew : 300));
          speed = speed && t - grew < 1500 ? speed * .6 + s * .4 : s;
          grew = t; came.push({ n: src.length, t });
        }
        if (writers.has(w) && t - last > 1000) whole = true;   // no frames come (a covered window): never wait for one
        if (whole || more > WHOLE || !live()) return w.land(whole || !live());
        writers.add(w);
        if (!last) last = t;
        run();
      },
      land(still) { came = []; last = 0; if (out !== src.length || pos !== out) draw(src.length, !still && live()); writers.delete(w); },
      frame(t) {
        if (!live()) { if (el.isConnected) w.land(true); writers.delete(w); return false; }
        const dt = Math.min(100, t - last); last = t;
        // the speed they come at, corrected so that AIM of it stays in hand
        pos = Math.min(src.length, pos + Math.max(speed * .3, speed + (src.length - pos - speed * AIM) / 400) * dt);
        while (came.length && t - came[0].t > LATE) due = came.shift().n;
        pos = Math.max(pos, due);
        if (t >= rest) {
          let n = !came.length && pos === src.length ? pos : wordEnd(src, out, Math.floor(pos), due);
          if (n > out) {
            // a sign nobody can read yet waits for the words that explain it
            const h = md.hold(src.slice(base), n - base, due - base) + base;
            if (h >= base) { n = Math.min(n, h); pos = Math.min(pos, Math.max(out, h)); }
          }
          if (n > out) { draw(n, true); if (inCell(src, n)) pos = Math.min(pos, n + 12); }
        }
        if (out < src.length) return true;
        writers.delete(w); last = 0; return false;
      },
      // the text as it stays: exactly render(text). (The caller keeps the reader's place.)
      end(text) {
        const soft = live() && out > 0;
        box.innerHTML = o.render(text);
        const as = box.innerHTML, all = box.content;
        kept = 0;
        change(b => lay(el, all, 0, b), soft);
        if (el.innerHTML !== as) el.innerHTML = as;
        w.close();
      },
      close() { over = true; writers.delete(w); }
    };
    return w;
  }

  // o: {box: the scroller, foot(): the line under the words, or null, end(): is
  // the end being followed, live(), put(): the scroll was set}
  function glide(o) {
    const box = o.box; let vel = 0, last = 0, top = -1, on = null;
    const y = () => { let e = o.foot(), n = 0; if (!e) return null; for (; e && e !== box && box.contains(e); e = e.offsetParent) n += e.offsetTop; return n; };
    if (box._up === undefined) {
      box._up = 0;
      const up = e => { if (e.type === "wheel" ? e.deltaY < 0 : /^(Arrow|Page)Up$|^Home$/.test(e.key) || e.key === " " && e.shiftKey) box._up = now(); };
      box.addEventListener("wheel", up, { passive: true }); box.addEventListener("keydown", up);
    }
    const g = {
      lag: 0,                                          // px it still has to go
      y,
      // The reader has just pressed Up or turned the wheel up, and the page has
      // not moved yet: a scroll written now would undo theirs.
      held: () => now() - (box._up || -1e9) < 400,
      // what stood at `was` (y() before the change) stands lower now
      grew(was) {
        const at = y(), px = was === null || at === null ? 0 : at - was;
        // (more than a few lines at once is not a line growing: the page is there)
        if (!o.live() || !box.clientHeight || px > 160) { g.stop(); return g.place(true); }
        if (!g.lag) { vel = 0; last = now(); }
        g.lag = Math.max(0, g.lag + px);
        g.place(true);
        if (g.lag) { glides.add(g); run(); }
      },
      // was: the end was followed before the page changed (after it, a page that
      // grew looks like one that was scrolled away from)
      place(was) {
        const max = box.scrollHeight - box.clientHeight, f = o.foot(); let l = g.lag;
        if (was || !g.held() && o.end()) {
          const to = Math.max(0, max - l);
          if (Math.abs(to - box.scrollTop) >= .5) box.scrollTop = to;    // (any write ends a scroll that is under way)
          top = box.scrollTop; o.put();
          if (top > 0) l = Math.min(l + 1, Math.max(0, max - top));      // (a scroll stops at whole pixels)
        }
        if (on && on !== f) on.style.translate = "";
        if ((on = f)) f.style.translate = l > .4 ? "0 " + -l + "px" : "";
      },
      // a spring with no swing in it
      frame(t) {
        if (box.scrollTop > top + 1 && box.scrollHeight - box.clientHeight - box.scrollTop < 2) g.stop();   // it was brought there
        if (!g.lag) { glides.delete(g); return false; }
        if (!o.live()) { g.stop(); g.place(); return false; }
        const dt = Math.min(.05, (t - last) / 1000), k = 26, a = vel + k * g.lag, e = Math.exp(-k * dt); last = t;
        g.lag = (g.lag + a * dt) * e; vel = (vel - k * a * dt) * e;
        if (g.lag < .4) g.lag = 0;
        g.place();
        if (g.lag) return true;
        glides.delete(g); return false;
      },
      stop() { g.lag = vel = 0; glides.delete(g); if (on) { on.style.translate = ""; on = null; } }
    };
    return g;
  }

  const land = () => { for (const w of [...writers]) w.land(D.hidden); };
  D.addEventListener("visibilitychange", () => { if (D.hidden) { land(); for (const f of fresh) levels[f.i].delete(f.r); fresh.clear(); for (const g of [...glides]) { g.stop(); g.place(); } } });
  root.hermesFlow = { open, glide, land, settled, busy: () => raf !== 0 };
})(window);
