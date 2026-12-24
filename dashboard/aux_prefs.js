// aux_prefs.js — theme and Reduce motion: applied at load, set in Settings.
//
// Auto-served at /aux_prefs.js, loaded after the inline dashboard script.
//   * Theme (Light / Dark / Auto): data-theme on :root + 'hermes_theme'. Auto
//     removes data-theme, so color-scheme:light dark and the
//     prefers-color-scheme media query pick the palette.
//   * Reduce motion: :root[data-reduce] + 'hermes_reduce', applied on load. A
//     CSS rule kills animation, transition and smooth scrolling on every
//     element AND its ::before/::after (`*` alone never matches a
//     pseudo-element). Script motion obeys it too (C03): Element.animate and
//     Motion One's animate() are gated here, so while EITHER this switch or the
//     OS setting asks for reduced motion every Web Animation lands on its end
//     state at once, and turning it on settles what is running. (index.html's
//     REDUCE const is the OS value at load and many callers never consult it;
//     this gate does not depend on them.)
//   * Both controls are rows of Settings > Appearance & Layout
//     (window.hermesPrefs.mountSettings, called by aux_settings_shell.js).
//
// Shared helpers ($, esc, setView, localStorage) are typeof-guarded so a
// headless render harness can never throw. Zero emoji, bespoke SVG.

(function () {
  "use strict";
  try {
    var D = (typeof document !== "undefined") ? document : null;
    if (!D || !D.createElement) return;

    // ---- guarded helpers ---------------------------------------------------
    function byId(id) {
      try { if (typeof $ === "function") { var r = $(id); if (r) return r; } } catch (e) {}
      try { return D.getElementById ? D.getElementById(id) : null; } catch (e) { return null; }
    }
    function E(s) { return (typeof esc === "function") ? esc(s) : String(s == null ? "" : s); }
    var HTML = D.documentElement || null;

    function lsGet(k) { try { return (typeof localStorage !== "undefined") ? localStorage.getItem(k) : null; } catch (e) { return null; } }
    function lsSet(k, v) { try { if (typeof localStorage !== "undefined") localStorage.setItem(k, v); } catch (e) {} }

    // element factory (createElement-based — no innerHTML for queryable nodes)
    function mk(tag, o) {
      var el = D.createElement(tag); o = o || {};
      if (o.cls) el.className = o.cls;
      if (o.id) el.id = o.id;
      if (o.text != null) el.textContent = o.text;
      if (o.html != null) el.innerHTML = o.html;
      if (o.attrs) for (var k in o.attrs) { try { el.setAttribute(k, o.attrs[k]); } catch (e) {} }
      if (o.on) el.onclick = o.on;
      if (o.kids) for (var i = 0; i < o.kids.length; i++) if (o.kids[i]) el.appendChild(o.kids[i]);
      return el;
    }
    function svg(inner) {
      return '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">' + inner + "</svg>";
    }

    // ---- bespoke icons (zero emoji) ----------------------------------------
    var ICON = {
      sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
      moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/>',
      // line glyphs only (no fill): Auto = a circle split down the middle
      auto: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18"/>'
    };

    // ---- one-time CSS (includes the real reduce-motion rule) ---------------
    function injectCSS() {
      if (byId("aux-prefs-css")) return;
      var css = [
        // the honest reduce-motion kill switch — active only when data-reduce is
        // set. Pseudo-elements are listed explicitly: `*` does not match them.
        ":root[data-reduce] *,:root[data-reduce] *::before,:root[data-reduce] *::after" +
          "{animation:none!important;transition:none!important;scroll-behavior:auto!important}",
        // the system segmented control: a tinted track, the chosen segment a
        // chip with a hairline (never a gradient accent block)
        ".pf-seg{display:flex;gap:2px;padding:2px;margin:0 0 4px;border-radius:8px;background:var(--glass-2);" +
          "border:0;box-shadow:inset 0 0 0 1px var(--hairline)}",
        ".pf-seg b{flex:1;display:inline-flex;align-items:center;justify-content:center;gap:8px;font-size:13px;" +
          "font-weight:500;color:var(--muted);min-height:28px;padding:0 4px;border-radius:6px;cursor:pointer;user-select:none;" +
          "transition-property:background-color,color,scale;transition-duration:.15s;" +
          "transition-timing-function:var(--ease-out,ease-out)}",
        ".pf-seg b .ic{width:16px;height:16px}",
        ".pf-seg b:hover{color:var(--ink)}",
        ".pf-seg b:focus-visible{outline:2px solid var(--iris);outline-offset:-2px}",
        ".pf-seg b.on{background:var(--chip);color:var(--ink);font-weight:500;box-shadow:inset 0 0 0 1px var(--hairline)}",
        // the theme row's control: 28px segments at 13px/500 in a 2px track
        ".pf-seg.set-seg{flex:0 0 auto;margin:0;width:252px}"
      ].join("");
      var st = mk("style", { id: "aux-prefs-css", html: css });
      (D.head || D.body || HTML).appendChild(st);
    }

    // ---- theme (Light / Dark / Auto) ---------------------------------------
    function currentTheme() {
      var s = lsGet("hermes_theme");
      if (s === "light" || s === "dark") return s;
      var a = HTML ? HTML.getAttribute("data-theme") : null;
      if (a === "light" || a === "dark") return a;
      return "auto";
    }
    function applyTheme(mode) {
      if (mode === "light") { if (HTML) HTML.setAttribute("data-theme", "light"); lsSet("hermes_theme", "light"); }
      else if (mode === "dark") { if (HTML) HTML.setAttribute("data-theme", "dark"); lsSet("hermes_theme", "dark"); }
      else { if (HTML) HTML.removeAttribute("data-theme"); lsSet("hermes_theme", "auto"); }
      reflectSeg(mode);
    }
    function reflectSeg(mode) {
      for (var j in setSegBtns) {
        if (!setSegBtns[j]) continue;
        try {
          setSegBtns[j].classList.toggle("on", j === mode);
          setSegBtns[j].setAttribute("aria-checked", j === mode ? "true" : "false");
          setSegBtns[j].setAttribute("tabindex", j === mode ? "0" : "-1");
        } catch (e) {}
      }
    }

    // ---- reduce motion (CSS above + the script-motion gate below) ----------
    function reduceOn() {
      try { if (HTML && HTML.getAttribute("data-reduce")) return true; } catch (e) {}
      return lsGet("hermes_reduce") === "1";
    }
    function applyReduce(on) {
      if (HTML) { if (on) HTML.setAttribute("data-reduce", "1"); else HTML.removeAttribute("data-reduce"); }
      lsSet("hermes_reduce", on ? "1" : "0");
      reflectReduce(on);
      if (on) settleMotion();
    }
    function reflectReduce(on) {
      if (setTogEl) { try { setTogEl.classList.toggle("on", !!on); setTogEl.setAttribute("aria-checked", on ? "true" : "false"); } catch (e) {} }
    }

    // Script motion (C03). CSS cannot reach a Web Animation, and Motion One
    // drives some of its values from JS, so both entry points are wrapped:
    // while reduced motion is asked for (this pref OR the OS, read live) an
    // animation keeps its keyframes and end state but takes no time.
    var OSMQ = null;
    try { OSMQ = (typeof matchMedia === "function") ? matchMedia("(prefers-reduced-motion: reduce)") : null; } catch (e) {}
    function lowMotion() {
      try { if (HTML && HTML.hasAttribute && HTML.hasAttribute("data-reduce")) return true; } catch (e) {}
      return !!(OSMQ && OSMQ.matches);
    }
    function stillTiming(opt) {
      var o = {}, k;
      if (typeof opt === "number") o.duration = opt;
      else if (opt && typeof opt === "object") for (k in opt) o[k] = opt[k];
      o.duration = 0; o.delay = 0; o.endDelay = 0; o.iterations = 1;
      return o;
    }
    function gateMotion() {
      try {
        var EP = (typeof Element !== "undefined") ? Element.prototype : null;
        if (EP && typeof EP.animate === "function" && !EP.animate.__hermesStill) {
          var nativeAnimate = EP.animate;
          var still = function (kf, opt) {
            return nativeAnimate.call(this, kf, lowMotion() ? stillTiming(opt) : opt);
          };
          still.__hermesStill = true;
          EP.animate = still;
        }
      } catch (e) {}
      try {
        var MO = (typeof window !== "undefined") ? window.Motion : null;
        if (MO && typeof MO.animate === "function" && !MO.animate.__hermesStill) {
          var motionAnimate = MO.animate;
          var mstill = function (a, b, c) {
            if (!lowMotion()) return motionAnimate.apply(this, arguments);
            // Motion One: duration 0 + delay 0 is its own "instant" path
            // (onComplete fires, .finished resolves) — same end state, no time
            var o = {}, k;
            if (c && typeof c === "object") for (k in c) o[k] = c[k];
            o.duration = 0; o.delay = 0; o.repeat = 0; o.repeatDelay = 0;
            return motionAnimate.call(this, a, b, o);
          };
          mstill.__hermesStill = true;
          MO.animate = mstill;
        }
      } catch (e) {}
    }
    // turning reduced motion ON mid-animation: jump what is running to its end
    // (CSS animations/transitions are the kill rule's job, so they are left
    // alone; an infinite one has no end, so it is cancelled)
    function settleMotion() {
      try {
        if (!D.getAnimations) return;
        D.getAnimations().forEach(function (a) {
          try {
            if ((typeof CSSAnimation !== "undefined" && a instanceof CSSAnimation) ||
                (typeof CSSTransition !== "undefined" && a instanceof CSSTransition)) return;
            var t = (a.effect && a.effect.getComputedTiming) ? a.effect.getComputedTiming() : null;
            if (t && t.iterations === Infinity) a.cancel(); else a.finish();
          } catch (e) {}
        });
      } catch (e) {}
    }
    gateMotion();
    try {
      if (OSMQ) {
        var onOS = function () { if (OSMQ.matches) settleMotion(); };
        if (OSMQ.addEventListener) OSMQ.addEventListener("change", onOS);
        else if (OSMQ.addListener) OSMQ.addListener(onOS);
      }
    } catch (e) {}

    // the two controls, as rows in Settings › Appearance & Layout
    var setSegBtns = { light: null, dark: null, auto: null }, setTogEl = null;

    // ---- install -----------------------------------------------------------
    injectCSS();
    if (reduceOn() && HTML) { try { HTML.setAttribute("data-reduce", "1"); } catch (e) {} }

    // ---- Settings › Appearance & Layout ----------------------------------------
    // aux_settings_shell calls mountSettings() on every relocate pass; it adds
    // ONE .set-block of native rows, once.
    function keyAct(el, fn) {
      try {
        el.addEventListener("keydown", function (e) {
          if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
            if (e.preventDefault) e.preventDefault();
            if (e.repeat) return;
            fn();
          }
        });
      } catch (x) {}
    }
    // the id is what a search hit scrolls to and flashes
    function setRow(id, label, sub, control) {
      return mk("div", { cls: "set-row", id: id, kids: [
        mk("div", { cls: "set-row-text", kids: [
          mk("div", { cls: "set-row-label", text: label }),
          mk("div", { cls: "set-row-sub", text: sub })
        ] }),
        control
      ] });
    }
    function mountSettings() {
      var panel = byId("sec-appearance");
      if (!panel || !panel.querySelector) return;
      var body = panel.querySelector(".set-body");
      if (!body || byId("set-appearance-block")) return;
      var block = mk("div", { cls: "set-block", id: "set-appearance-block" });

      var seg = mk("div", { cls: "pf-seg set-seg", attrs: { role: "radiogroup", "aria-label": "Theme" } });
      var order = ["light", "dark", "auto"];
      [["light", "Light", ICON.sun], ["dark", "Dark", ICON.moon], ["auto", "Auto", ICON.auto]].forEach(function (o) {
        var b = mk("b", {
          attrs: { role: "radio", "aria-checked": "false", tabindex: "-1" },
          html: svg(o[2]) + "<span>" + E(o[1]) + "</span>",
          on: function () { applyTheme(o[0]); }
        });
        keyAct(b, function () { applyTheme(o[0]); });
        try {
          b.addEventListener("keydown", function (e) {
            var i = order.indexOf(o[0]), n = -1;
            if (e.key === "ArrowRight" || e.key === "ArrowDown") n = (i + 1) % 3;
            else if (e.key === "ArrowLeft" || e.key === "ArrowUp") n = (i + 2) % 3;
            if (n < 0) return;
            if (e.preventDefault) e.preventDefault();
            applyTheme(order[n]);
            try { setSegBtns[order[n]].focus({ focusVisible: true }); } catch (x) {}
          });
        } catch (x) {}
        setSegBtns[o[0]] = b;
        seg.appendChild(b);
      });
      block.appendChild(setRow("set-row-theme", "Theme", "Light, dark, or follow macOS", seg));

      setTogEl = mk("span", { cls: "pf-tog", id: "set-reduce-tog",
        attrs: { role: "switch", tabindex: "0", "aria-checked": "false", "aria-label": "Reduce motion" }, kids: [mk("i")] });
      setTogEl.onclick = function () { applyReduce(!reduceOn()); };
      keyAct(setTogEl, function () { applyReduce(!reduceOn()); });
      block.appendChild(setRow("set-row-motion", "Reduce motion", "Stills UI animation", setTogEl));

      var cust = mk("button", { text: "Customize the Hub", attrs: { type: "button" } });
      cust.onclick = function () {
        try { if (typeof setView === "function") setView("hub"); } catch (x) {}
        try { var t = byId("edit-toggle"); if (t && t.getAttribute("aria-pressed") !== "true") t.click(); } catch (x) {}
      };
      block.appendChild(setRow("set-row-widgets", "Hub widgets", "Add, remove and reorder the widgets on the Hub", cust));

      var anchor = body.querySelector("[data-legacy-slot]");
      if (anchor && anchor.parentNode === body) body.insertBefore(block, anchor); else body.appendChild(block);
      reflectSeg(currentTheme());
      reflectReduce(reduceOn());
    }
    try { if (typeof window !== "undefined") window.hermesPrefs = { mountSettings: mountSettings }; } catch (e) {}

  } catch (e) {
    // never let a failure here break the page
    try { if (typeof console !== "undefined") console.warn("aux_prefs failed:", e); } catch (x) {}
  }
})();
