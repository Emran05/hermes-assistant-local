// aux_newsdesk.js — frontend for the news-desk widgets:
//   * framing ("Every Lens") — one story, framed by each outlet's lean
//   * trends  ("Trend Radar") — what's accelerating across the feeds  [added later]
// Mirrors the aux_claude_usage.js widget idiom: WICONS.<id> (glyph paths),
// RENDER.<id> (compact body), EXPAND_RENDER.<id> (pop-out). No emoji.
(function () {
  "use strict";
  function E(s) { return (typeof esc === "function") ? esc(s) : String(s == null ? "" : s); }
  // Feed URLs are untrusted (B18.2): a raw <a href> is a navigation the app
  // shell hands to macOS, which opens ANY scheme. Only an absolute http(s)
  // URL becomes a link — through index.html's httpUrl() — and it opens with
  // window.open, exactly like wireLinks(); anything else is plain text.
  function U(u) { return (typeof httpUrl === "function") ? httpUrl(u) : ""; }
  function wireOpen(root) {
    var as = root.querySelectorAll("a[data-url]");
    for (var i = 0; i < as.length; i++) {
      as[i].onclick = function (e) {
        e.preventDefault(); e.stopPropagation();
        var u = U(this.getAttribute("data-url"));
        if (u) window.open(u, "_blank", "noopener");
      };
    }
  }

  // the lean is named in words beside a small neutral dot: the label tells
  // the outlets apart, so the dot carries no hue of its own (tokens only)
  function leanTag(lean, w) {
    return'<span style="flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;color:var(--muted);font-size:12px;min-width:' + w + 'px">' +
      '<i aria-hidden="true" style="width:6px;height:6px;border-radius:50%;background:var(--faint);flex:none"></i>' + E(lean) + "</span>";
  }

  if (typeof WICONS !== "undefined") {
    // two overlapping lenses — "different views of the same thing"
    WICONS.framing =
      '<circle cx="9.5" cy="12" r="5.6"/>' +
      '<circle cx="14.5" cy="12" r="5.6"/>';
  }
  // the pop-outs' description lines live in index.html's WIDGET_DESC (one source)

  if (typeof RENDER !== "undefined") {
    RENDER.framing = function (body, data, mslot) {
      var d = data || {}, stories = d.stories || [];
      if (d.error) { body.innerHTML = '<div class="w-err">Could not load every lens</div>'; return; }
      if (!stories.length) {
        body.innerHTML = '<div class="hint">No cross-outlet stories in the last day yet — the hourly gather is still filling in</div>';
        return;
      }
      if (mslot) mslot.textContent = stories.length + " stories";
      var h = "";
      stories.slice(0, 3).forEach(function (s) {
        h += '<div style="padding:8px 0;border-bottom:1px solid var(--hairline)">' +
          '<div style="font-weight:500;font-size:13px;line-height:20px;margin-bottom:4px">' + E(s.label) + "</div>";
        (s.angles || []).slice(0, 4).forEach(function (a) {
          h += '<div style="display:flex;gap:8px;align-items:baseline;font-size:12px;line-height:20px;margin:0">' +
            leanTag(a.lean, 64) +
            '<span style="color:var(--ink);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + E(a.title) +
            ' <span class="w-sub">' + E(a.source) + "</span></span></div>";
        });
        h += "</div>";
      });
      body.innerHTML = h;
    };
  }

  // a pop-out whose data did not arrive is not an empty one (index.html's
  // popFail: the sentence and Retry; a suite without it gets the sentence)
  function failed(el, id, noun, why) {
    if (typeof popFail === "function") popFail(el, id, why);
    else el.innerHTML = '<div class="hint">Could not load ' + noun + "</div>";
  }

  if (typeof EXPAND_RENDER !== "undefined") {
    EXPAND_RENDER.framing = function (el, d) {
      d = d || {}; var stories = d.stories || [];
      if (d.error) { failed(el, "framing", "every lens", d.error); return; }
      if (!stories.length) { el.innerHTML = '<div class="hint">No cross-outlet stories yet.</div>'; return; }
      // the sentence that explains it is the pop-out's description line
      // (index.html's WIDGET_DESC.framing), so the body starts with the stories
      var h = "";
      stories.forEach(function (s) {
        h += '<div style="margin:0 0 16px;padding-bottom:12px;border-bottom:1px solid var(--hairline)">' +
          '<div style="font-weight:500;font-size:13px;line-height:20px;margin-bottom:8px">' + E(s.label) +
          ' <span class="w-sub" style="font-weight:400">· ' + E(s.sources) + " outlets</span></div>";
        (s.angles || []).forEach(function (a) {
          var u = U(a.url), tag = u ? 'a href="#" data-url="' + E(u) + '"' : "span";
          h += '<div style="display:flex;gap:8px;align-items:baseline;margin:4px 0">' +
            leanTag(a.lean, 72) +
            "<" + tag + ' style="color:var(--ink);text-decoration:none;font-size:13px">' +
            E(a.title) + ' <span class="w-sub">— ' + E(a.source) + "</span></" + (u ? "a" : "span") + "></div>";
        });
        h += "</div>";
      });
      el.innerHTML = h;
      wireOpen(el);
    };
  }

  // ==== Trend Radar ========================================================
  // every sparkline is the one neutral line (no accent at rest, the Hub's
  // spark rule); the kind is named by the word beside it
  var SPARK_C = "color-mix(in srgb,var(--ink) 55%,transparent)";

  function _tspark(arr) {
    arr = arr || [];
    if (arr.length < 2) return '<span style="display:inline-block;width:36px"></span>';
    var max = Math.max.apply(null, arr) || 1, w = 36, hh = 12, n = arr.length;
    var pts = arr.map(function (v, i) {
      return (i / (n - 1) * w).toFixed(1) + "," + (hh - (v / max) * hh).toFixed(1);
    }).join(" ");
    return '<svg width="' + w + '" height="' + hh + '" style="flex:0 0 auto"><polyline points="' +
      pts + '" fill="none" stroke="' + SPARK_C + '" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }

  if (typeof WICONS !== "undefined") {
    WICONS.trends =
      '<path d="M4 15l4-4 3 3 5-6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M13.5 8h3.5v3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>';
  }

  if (typeof RENDER !== "undefined") {
    RENDER.trends = function (body, data, mslot) {
      var d = data || {}, rising = d.rising || [];
      if (d.error) { body.innerHTML = '<div class="w-err">Could not load trend radar</div>'; return; }
      if (!rising.length) { body.innerHTML = '<div class="hint">Gathering — trends appear once the hourly feed pass runs</div>'; return; }
      if (mslot) mslot.textContent = (d.days > 1 ? d.days + "d history" : "today");
      var h = "";
      rising.slice(0, 7).forEach(function (e) {
        h += '<div style="display:flex;align-items:center;gap:12px;padding:8px 0;border-bottom:1px solid var(--hairline)">' +
          '<span style="flex:1;min-width:0;font-weight:500;font-size:13px;line-height:20px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + E(e.entity) + "</span>" +
          _tspark(e.spark) +
          '<span style="flex:0 0 auto;font-size:12px;color:var(--muted);min-width:48px;text-align:right">' + E(e.kind) + "</span>" +
          '<span class="num" style="flex:0 0 auto;font-weight:500;min-width:24px;text-align:right">' + E(e.today) + "</span></div>";
      });
      body.innerHTML = h;
    };
  }

  if (typeof EXPAND_RENDER !== "undefined") {
    EXPAND_RENDER.trends = function (el, d) {
      d = d || {}; var rising = d.rising || [];
      if (d.error) { failed(el, "trends", "trend radar", d.error); return; }
      if (!rising.length) { el.innerHTML = '<div class="hint">No trends yet.</div>'; return; }
      var note = d.days > 1
        ? "Mentions today vs the last " + (d.days - 1) + "-day baseline — rising = accelerating."
        : "Today's hottest topics. Acceleration sharpens as the daily ledger fills.";
      var h = '<div style="font-size:12px;color:var(--muted);margin-bottom:12px;max-width:72ch">' + note + "</div>";
      rising.forEach(function (e) {
        h += '<div style="display:flex;align-items:center;gap:12px;margin:8px 0">' +
          '<span style="flex:1;font-weight:500;font-size:13px">' + E(e.entity) + "</span>" +
          _tspark(e.spark) +
          '<span style="flex:0 0 auto;font-size:12px;color:var(--muted);min-width:48px;text-align:right">' + E(e.kind) + "</span>" +
          '<span class="w-sub" style="flex:0 0 auto;min-width:70px;text-align:right">' + E(e.today) + " today · " + E(e.avg) + " avg</span></div>";
      });
      el.innerHTML = h;
    };
  }
})();
