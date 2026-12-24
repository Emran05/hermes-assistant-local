// aux_md.js — the ONE Markdown renderer for every surface that shows model text:
// the chat (index.html renderMd), deep cards (aux_agent.js), the menu-bar Quick
// Ask popover (aux_quickask.js loads this file itself, because the popover's
// HTML shell is frozen inside main.swift) and Needs-you drafts (aux_needsyou.js).
//
// Escape-FIRST: the whole source is HTML-escaped before any Markdown is
// recognised, so model output can never inject markup. Links are http(s) only;
// images render as links (a local-first app must not fetch remote images on a
// model's say-so).
//
// Supported: fenced code (language class), headings 1–6, paragraphs with line
// breaks, bullet / ordered / task lists incl. nesting and loose items,
// blockquotes (rendered recursively), horizontal rules, GFM tables with
// alignment, inline code / bold / italic / strikethrough / links / bare URLs,
// and <think>…</think> reasoning blocks (collapsed once closed).
(function (root) {
  "use strict";
  var ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return ESC[c]; });
  }

  // ---- inline ---------------------------------------------------------------
  // Operates on ALREADY-ESCAPED text. Code spans and links are lifted out first
  // so emphasis rules never touch their contents (snake_case URLs, `**` in code).
  // A lifted fragment is a TOK-delimited index into `stash`; the source's own
  // NULs are dropped on entry, so every token in the text is one keep() made,
  // and a fragment only ever holds tokens made BEFORE it (a link's text can be
  // a code span) — which is why restore() can recurse and always terminates.
  // URLs never contain a token, so no fragment is ever restored into an href.
  var URL_RE = "https?:\\/\\/[^\\s<\\u0000]*[^\\s<.,;:!?\\u0000]";
  var BARE_URL = new RegExp("(^|[\\s(])(" + URL_RE + ")", "g");
  // [text](url): the url may hold balanced (…) groups (Wikipedia's
  // Foo_(bar)); a lone "(" is still allowed, so an unbalanced url ends at its
  // first ")" exactly as before.
  var MD_LINK = /!?\[([^\]\n]*)\]\((https?:(?:[^()\s\u0000]|\([^()\s\u0000]*\)|\()+)\)/g;
  var TOK = "\u0000", PIPE = "\u0001";
  // GFM autolink end: trailing punctuation is prose, and a trailing ")" stays
  // in the url only while the url's parentheses still balance — so
  // "(see https://x.y/a)" keeps its ")" outside and ".../Foo_(bar)" keeps it in.
  function splitUrl(u) {
    var opens = (u.match(/\(/g) || []).length, closes = (u.match(/\)/g) || []).length, tail = "", c;
    for (;;) {
      c = u.charAt(u.length - 1);
      if (c && ".,;:!?".indexOf(c) >= 0) { tail = c + tail; u = u.slice(0, -1); }
      else if (c === ")" && closes > opens) { tail = c + tail; u = u.slice(0, -1); closes--; }
      else return [u, tail];
    }
  }
  function inline(s) {
    var stash = [];
    s = String(s == null ? "" : s).replace(/\u0000/g, "");
    function keep(html) { stash.push(html); return TOK + (stash.length - 1) + TOK; }
    function restore(t) { return t.replace(/\u0000(\d+)\u0000/g, function (_, i) { return restore(stash[+i] || ""); }); }
    function link(u, t) { return keep('<a href="' + u + '" target="_blank" rel="noopener">' + (t || u) + "</a>"); }
    s = s.replace(/`([^`\n]+)`/g, function (_, c) { return keep("<code>" + c + "</code>"); });
    s = s.replace(MD_LINK, function (_, t, u) { return link(u, t); });
    s = s.replace(BARE_URL, function (m, pre, u) {
      var p = splitUrl(u);
      return /^https?:\/\/./.test(p[0]) ? pre + link(p[0]) + p[1] : m;
    });
    s = s.replace(/\*\*\*(\S(?:[^*\n]*?\S)?)\*\*\*/g, "<strong><em>$1</em></strong>");
    s = s.replace(/\*\*(\S(?:[^*\n]*?\S)?)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^\w*])\*(\S(?:[^*\n]*?\S)?)\*(?![\w*])/g, "$1<em>$2</em>");
    s = s.replace(/(^|[^\w])__(\S(?:[^_\n]*?\S)?)__(?!\w)/g, "$1<strong>$2</strong>");
    s = s.replace(/(^|[^\w])_(\S(?:[^_\n]*?\S)?)_(?!\w)/g, "$1<em>$2</em>");
    s = s.replace(/~~(\S(?:[^~\n]*?\S)?)~~/g, "<del>$1</del>");
    return restore(s);
  }

  // ---- blocks ---------------------------------------------------------------
  var RE = {
    fence: /^\s*(`{3,}|~{3,})\s*([^\s`]*)/,
    heading: /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/,
    hr: /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/,
    ul: /^(\s*)[-*+]\s+(.*)$/,
    ol: /^(\s*)(\d{1,9})[.)]\s+(.*)$/,
    quote: /^\s*&gt;\s?(.*)$/,
    tableSep: /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/
  };
  function cells(line) {
    var t = line.replace(/\\\|/g, PIPE).trim();
    if (t.charAt(0) === "|") t = t.slice(1);
    if (t.charAt(t.length - 1) === "|") t = t.slice(0, -1);
    return t.split("|").map(function (c) { return c.replace(/\u0001/g, "|").trim(); });
  }
  function align(c) {
    var l = c.charAt(0) === ":", r = c.charAt(c.length - 1) === ":";
    return l && r ? "center" : r ? "right" : l ? "left" : "";
  }
  function cell(tag, a, html) { return "<" + tag + (a ? ' style="text-align:' + a + '"' : "") + ">" + html + "</" + tag + ">"; }

  // Blockquotes render recursively, one level per ">"; past this depth the
  // rest of the line is plain text (8000 nested ">" used to overflow the stack
  // and throw out of render()).
  var MAX_QUOTE = 50;

  // `lines` are already escaped. Returns HTML. `depth` = enclosing blockquotes.
  function renderLines(lines, depth) {
    depth = depth || 0;
    var out = [], para = [], lst = [], i = 0, n = lines.length, blank = false, m;
    function top() { return lst[lst.length - 1]; }
    function flushPara() { if (para.length) { out.push("<p>" + para.join("<br>") + "</p>"); para = []; } }
    function popList() { var t = lst.pop(); if (t.open) out.push("</li>"); out.push("</" + t.type + ">"); }
    function closeLists() { while (lst.length) popList(); }
    function openTag(type, start) { return type === "ol" && start && start !== 1 ? '<ol start="' + start + '">' : "<" + type + ">"; }
    function taskify(text) {
      var t = text.match(/^\[([ xX])\]\s+([\s\S]*)$/);
      if (!t) return inline(text);
      return '<label class="md-task"><input type="checkbox" disabled' + (t[1] === " " ? "" : " checked") + "> " + inline(t[2]) + "</label>";
    }
    function item(type, indent, text, start) {
      flushPara();
      while (lst.length && indent <= top().indent - 2) popList();
      var t = top();
      if (!t) { lst.push({ type: type, indent: indent, open: false }); out.push(openTag(type, start)); }
      else if (indent >= t.indent + 2 && t.open) { lst.push({ type: type, indent: indent, open: false }); out.push(openTag(type, start)); }
      else if (t.type !== type) { popList(); lst.push({ type: type, indent: indent, open: false }); out.push(openTag(type, start)); }
      t = top();
      if (t.open) out.push("</li>");
      out.push("<li>" + taskify(text)); t.open = true;
    }
    while (i < n) {
      var raw = lines[i];
      if ((m = raw.match(RE.fence))) {
        flushPara(); closeLists();
        var fence = m[1], lang = (m[2] || "").replace(/[^\w+#.-]/g, "").slice(0, 24), buf = [];
        var closeRe = new RegExp("^\\s*" + fence.charAt(0) + "{" + fence.length + ",}\\s*$");
        i++;
        while (i < n && !closeRe.test(lines[i])) { buf.push(lines[i]); i++; }
        out.push("<pre><code" + (lang ? ' class="lang-' + lang + '" data-lang="' + lang + '"' : "") + ">" + buf.join("\n") + "</code></pre>");
        i++; blank = false; continue;
      }
      if (raw.trim() === "") { flushPara(); blank = true; i++; continue; }
      if (depth < MAX_QUOTE && RE.quote.test(raw)) {
        flushPara(); closeLists();
        var q = [];
        while (i < n && (m = lines[i].match(RE.quote))) { q.push(m[1]); i++; }
        out.push("<blockquote>" + renderLines(q, depth + 1) + "</blockquote>"); blank = false; continue;
      }
      if (RE.hr.test(raw)) { flushPara(); closeLists(); out.push("<hr>"); i++; blank = false; continue; }
      if ((m = raw.match(RE.heading))) {
        flushPara(); closeLists();
        var lvl = m[1].length;
        out.push("<h" + lvl + ">" + inline(m[2]) + "</h" + lvl + ">"); i++; blank = false; continue;
      }
      if (raw.indexOf("|") >= 0 && i + 1 < n && lines[i + 1].indexOf("|") >= 0 && RE.tableSep.test(lines[i + 1])) {
        flushPara(); closeLists();
        var head = cells(raw), al = cells(lines[i + 1]).map(align), t = '<div class="md-table"><table><thead><tr>';
        head.forEach(function (c, k) { t += cell("th", al[k], inline(c)); });
        t += "</tr></thead><tbody>"; i += 2;
        while (i < n && lines[i].trim() !== "" && lines[i].indexOf("|") >= 0) {
          var row = cells(lines[i]); t += "<tr>";
          for (var k = 0; k < head.length; k++) t += cell("td", al[k], inline(row[k] || ""));
          t += "</tr>"; i++;
        }
        out.push(t + "</tbody></table></div>"); blank = false; continue;
      }
      if ((m = raw.match(RE.ul))) { item("ul", m[1].length, m[2]); i++; blank = false; continue; }
      // an ordered item may only interrupt a paragraph when it starts at 1 (CommonMark),
      // so "2024. It was…" mid-paragraph stays prose.
      if ((m = raw.match(RE.ol)) && (!para.length || m[2] === "1" || lst.length)) {
        item("ol", m[1].length, m[3], parseInt(m[2], 10)); i++; blank = false; continue;
      }
      if (lst.length && top().open && /^\s{2,}\S/.test(raw)) {   // indented text under an item
        out.push("<br>" + inline(raw.trim())); i++; blank = false; continue;
      }
      closeLists();
      para.push(inline(raw.replace(/\s+$/, "").replace(/\\$/, "")));
      i++; blank = false;
    }
    flushPara(); closeLists();
    return out.join("");
  }

  function block(text) { return renderLines(esc(text).split("\n")); }

  // <think>…</think> (Qwen-style reasoning) → collapsed <details>; a block that
  // is still open (streaming) stays expanded until its closing tag arrives.
  var THINK = /<think>\s*([\s\S]*?)\s*(?:<\/think>|$)/g;
  // Never throws: callers render a whole history in one loop (loadHistory), so
  // one message the renderer cannot handle must degrade to its escaped text
  // (index.html renderMd's own no-renderer fallback) instead of ending the loop.
  function render(src) {
    src = String(src == null ? "" : src).replace(/\r\n?/g, "\n");
    try { return renderSrc(src); }
    catch (e) { return "<p>" + esc(src).replace(/\n/g, "<br>") + "</p>"; }
  }
  // A reply that is still being written, without the list marker (or the empty
  // tick box) at its very end: that comes with the first word after it. A number
  // counts as one once a blank follows; "42." can be the whole answer.
  var OPEN = /(^|\n)[ \t>]*(?:[-*+]|\d{1,9}[.)](?=[ \t]))[ \t]*(?:\[[ xX]?\]?[ \t]*)?$/;
  function soFar(src) { return String(src == null ? "" : src).replace(OPEN, "$1"); }
  // ---- a reply on its way in ----
  // draft(src, n): what render() is given for the first `n` letters of a reply of
  // which `src` is known so far, so that no raw sign shows for the moment until
  // the rest of it is there. The known words after the cut say what a sign before
  // it is: a bold word, a link or a code word that is cut in two is closed, as the
  // whole will be. Where they do not say it yet:
  //   ` or ~~ before a word, ** before a capital or a number, a table's head once
  //   it has two bars: drawn as what they nearly always are, for LIMIT letters;
  //   a single * or _, **kwargs, a [, half a <think>: nobody knows. They are
  //   drawn as they are written, never as a guess. hold() says where the first
  //   of them stands, for a caller that can wait a moment before it draws them.
  // Only for unfinished text; what is finished is drawn by render() alone.
  var MASK = "\u0002", ROW = /^\s*\|[\s|]*[^\s|]/, LIMIT = 160;
  var COMMON = /^\*+[a-z]/;                            // **kwargs, or a word in bold
  function mask(m) { return MASK.repeat(m.length); }
  // One line (or one cell): `n` letters of `full` are drawn; over: it is all there.
  // -> [text, holds]. A mark is {a: where it opens, o: letters of its opening, e:
  // where its words end, b: its end, c: what closes it}.
  function closeLine(full, n, over) {
    var marks = [], holds = [], seen = full, m, at, end = full.length;
    function pairs(re, o) {
      seen = seen.replace(re, function (_, pre, x, at) {
        at += pre.length;
        marks.push({ a: at, o: o, e: at + x.length - o, b: at + x.length, c: x.slice(-o) });
        return pre + mask(x);
      });
    }
    function guess(a, o, e, c) { marks.push({ a: a, o: o, e: e, b: Infinity, c: c }); }
    // the last run of a sign, with nothing of its kind after it
    function run(sign, kinds) {
      var r = new RegExp("(\\" + sign + "+)([^\\" + sign + "]*)$").exec(seen);
      if (!r || end - r.index > LIMIT) return;
      var k = r[1].length, after = r[2], pre = seen.charAt(r.index - 1), word = /\w/.test(pre);
      if (!after) { if (k < 4 && !(word && sign === "_")) holds.push(r.index); }      // the very end: anything
      else if (/^\s/.test(after)) return;            // it opens nothing
      else if (kinds.indexOf(k) >= 0 && !word && pre !== "/" && !/^[\/.,;:)\]}=|]/.test(after) && !COMMON.test(r[0])) guess(r.index, k, end, r[1]);
      else if (k > 1 && k < 4 && kinds.length || k < 3 && !word && sign !== "~") holds.push(r.index);
    }
    pairs(/()(`[^`]+`)/g, 1);
    var tick = over ? -1 : seen.lastIndexOf("`");
    if (tick >= 0 && end - tick <= LIMIT) {
      if (/^`[^\s`]/.test(seen.slice(tick)) && !/[\w`]/.test(seen.charAt(tick - 1))) {
        guess(tick, 1, end, "`"); seen = seen.slice(0, tick);        // (nothing is a mark in there)
      } else holds.push(tick - (/`*$/.exec(seen.slice(0, tick))[0].length));
    }
    seen = seen.replace(MD_LINK, function (x, words, url, at) {
      var o = x.charAt(0) === "!" ? 2 : 1, e = at + o + words.length;
      marks.push({ a: at, o: o, e: e, b: at + x.length, c: full.slice(e, at + x.length) });
      return mask(x);
    });
    if (!over && (m = /!?\[[^\]]*(?:\](?:\((?:h|ht|htt|https?|https?:\S*)?)?)?$/.exec(seen)) && end - m.index <= 2 * LIMIT) {
      at = m.index;
      var to = m[0].search(/\]\(http/), words = m[0].charAt(0) === "!" ? 2 : 1;
      if (to > 0) {                                    // a link whose address is still coming: its words
        marks.push({ a: at, o: words, e: at + to, b: Infinity, c: "", bare: true });
        seen = seen.slice(0, at);
      } else for (; at >= 0; at = seen.indexOf("[", at + words), words = 1) {
        // a[0] and [0, 1) are no links
        var inner = seen.slice(at + words);
        if (/[\w)\]]/.test(seen.charAt(at - 1)) || /^[^(]*\)/.test(inner)) continue;
        holds.push(at); break;
      }
    }
    seen = seen.replace(/(^|[\s(])(https?:\/\/[^\s<]*)/g, function (_, pre, u) { return pre + mask(u); });
    // **so far*: the first half of what closes it
    if (!over && (m = /(^|[^\w\/*~])(\*{2,3}|~~)[^\s*~](?:[^*~]*[^\s*~])?(\*{1,2}|~)$/.exec(seen))
        && m[2].charAt(0) === m[3].charAt(0) && m[3].length < m[2].length && end - m.index <= LIMIT) {
      at = m.index + m[1].length;
      if (COMMON.test(seen.slice(at))) holds.push(at); else guess(at, m[2].length, end - m[3].length, m[2]);
      seen = seen.slice(0, at) + mask(seen.slice(at));
    }
    pairs(/()(\*\*\*\S(?:[^*]*?\S)?\*\*\*)/g, 3);
    pairs(/()(\*\*\S(?:[^*]*?\S)?\*\*)/g, 2);
    pairs(/(^|[^\w*])(\*\S(?:[^*]*?\S)?\*(?![\w*]))/g, 1);
    pairs(/(^|\W)(__\S(?:[^_]*?\S)?__(?!\w))/g, 2);
    pairs(/(^|[^\w])(_\S(?:[^_]*?\S)?_(?!\w))/g, 1);
    pairs(/()(~~\S(?:[^~]*?\S)?~~)/g, 2);
    if (!over) {
      run("*", [2, 3]); run("_", []); run("~", [2]);
      if ((m = /<\/?(?:t(?:h(?:i(?:nk?)?)?)?)?$/.exec(seen))) holds.push(m.index);
    }
    // the cut: a mark it falls in is closed there, one with no word yet is left out
    var cut = n, tail = "", bare = null;
    marks = marks.filter(function (k) { return k.a < n && n < k.b; }).sort(function (x, y) { return x.a - y.a; });
    marks = marks.filter(function (k) {
      if (k.a >= cut) return false;
      if (n <= k.a + k.o) { cut = k.a; return false; }
      cut = Math.min(cut, k.e);
      return true;
    });
    var text = full.slice(0, cut);
    if (marks.length) text = text.replace(/\s+$/, "");
    marks.forEach(function (k) { if (k.bare) bare = k; tail = k.c + tail; });
    if (bare) text = text.slice(0, bare.a) + text.slice(bare.a + bare.o);
    return [text + tail, holds];
  }
  function bar(l, from) { var m = /(^|[^\\])\|/.exec(l.slice(from)); return m ? from + m.index + m[0].length : -1; }   // after the next |
  // -> [text, holds]
  function look(src, n) {
    src = String(src == null ? "" : src); if (n === undefined) n = src.length;
    var lines = soFar(src.slice(0, n)).split("\n"), k = lines.length - 1, fence = null, at = 0, start = 0, i, m;
    for (i = 0; i <= k; i++) {
      if (fence) { if (fence.test(lines[i])) fence = null; }
      else if ((m = lines[i].match(RE.fence))) { fence = new RegExp("^\\s*" + m[1].charAt(0) + "{" + m[1].length + ",}\\s*$"); at = i; }
      if (i < k) start += lines[i].length + 1;
    }
    if (fence) {                                       // its box comes with its first line
      if (!lines.slice(at + 1).join("").trim()) return [lines.slice(0, at).join("\n"), []];
      if (/^\s*[`~]+\s*$/.test(lines[k])) lines.pop();
      return [lines.join("\n"), []];
    }
    // the line that is cut, as far as it is known, and what is known of the next
    var stop = src.indexOf("\n", start), over = stop >= 0, full = src.slice(start, over ? stop : src.length), l = lines[k], holds = [];
    // a mark that is nothing yet: #, half a rule or a fence, > with no words
    if (!(over && l.length === full.length) && /^[ \t>]*(?:#{1,6}|-{1,2}|[*_]{1,3}|[`~]{1,2}|[|:][|: \t]*)?[ \t]*$/.test(l)) {
      l = lines[k] = ""; if (!k) return ["", []];
    }
    // a table: does this line, or the one above it, head one?
    var last = l || !k ? k : k - 1, head = -1, table = false;
    for (i = last; i > 0 && ROW.test(lines[i]) && ROW.test(lines[i - 1]); i--);
    if (ROW.test(lines[i])) {
      if (i < k - 1 || i === k - 1 && RE.tableSep.test(l) && cells(l).length >= cells(lines[i]).length) table = i;   // it is one, or it is none
      else {
        var more = i === k ? over ? src.slice(stop + 1) : "" : src.slice(start), e = more.indexOf("\n"), under = e < 0 ? more : more.slice(0, e);
        var h = i === k ? full : lines[i], sep = /^[\s|:-]*$/.test(under);
        if (under && !sep || e >= 0 && !(under.indexOf("|") >= 0 && RE.tableSep.test(under))) table = false;
        else if (under.indexOf("-") >= 0 || /^\s*\|\s/.test(h) && bar(h, bar(h, 0)) > 0) { table = true; head = i; }
        else holds.push(i === k ? start : start - lines[i].length - 1);      // |x| may be the size of x
      }
    }
    if (l) {
      var from = 0, to = full.length, cell = over;
      if (table !== false) {                           // its cells stand for themselves
        for (i = bar(l, 0); i >= 0; i = bar(l, i)) from = i;
        if ((i = bar(full, from)) >= 0) { to = i - 1; cell = true; }
      }
      var r = closeLine(full.slice(from, to), Math.min(l.length, to) - from, cell);
      lines[k] = full.slice(0, from) + r[0];
      r[1].forEach(function (x) { holds.push(start + from + x); });
    }
    if (head >= 0) lines.splice(head + 1, 1, "|" + cells(lines[head]).map(function () { return "-|"; }).join(""));
    return [soFar(lines.join("\n")), holds];
  }
  function draft(src, n) { return look(src, n)[0]; }
  // Where the first sign stands, at `from` or after it and before the cut, that
  // the known words do not explain yet; -1: none.
  function hold(src, n, from) {
    var h = look(src, n)[1].filter(function (x) { return x >= (from || 0) && x < n; });
    return h.length ? Math.min.apply(null, h) : -1;
  }
  function renderSrc(src) {
    if (src.indexOf("<think>") < 0) return block(src);
    var html = "", last = 0, m;
    THINK.lastIndex = 0;
    while ((m = THINK.exec(src))) {
      html += block(src.slice(last, m.index));
      var closed = /<\/think>$/.test(m[0]);
      if (m[1]) {
        html += '<details class="md-think"' + (closed ? "" : " open") + "><summary>" +
          (closed ? "Reasoning" : "Reasoning…") + "</summary>" + block(m[1]) + "</details>";
      }
      last = m.index + m[0].length;
    }
    return html + block(src.slice(last));
  }

  var api = { esc: esc, inline: inline, render: render, soFar: soFar, draft: draft, hold: hold, version: 1 };
  root.hermesMd = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : this);
