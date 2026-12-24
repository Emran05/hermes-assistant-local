/* aux_agent.js — the flagship Agent page (UI restructure B1 + B2).
 *
 * Loaded LAST (after expand.js + every aux_*.js) so its retab sees the final
 * tab DOM and it can re-mount sibling renderers later (B5). It WRAPS existing
 * hooks — it never rewrites them:
 *
 *   B1 SHELL
 *     · injects #view-agent into .stage: the page's strip (the conversation's
 *       name, its menu, #ag-note), the conversation under it in one column, and
 *       the activity panel (#agent-rail) behind its button at the right end of
 *       the strip; all CSS in one injected <style>. The conversations, Tools
 *       and Local AI are #chat-side, in the sidebar.
 *     · wraps setView() to add an 'agent' view + an "Agent" tab between Hub and
 *       Settings; aliases old keys (console/desktop -> agent, settings -> mind);
 *       migrates localStorage hermes_view.
 *     · on entering Agent, RE-PARENTS the live chat DOM (.chatcol = #msgs +
 *       composer) into #agent-stream; RETURNS it on exit, where the deck keeps
 *       it unshown: the chat lives on this page only (owner decision
 *       2026-11-12; index.html openChat() brings the owner here).
 *
 *   B2 THE ALIVE MOMENT
 *     · Status hero: one state bead (a working state in --iris, an approval in
 *       --warn; Claude is named, not coloured) + a labelled state line (never a
 *       bare spinner) + a DISPLAY-ONLY brain read-out in muted text ("Local
 *       model" at rest and while a tool runs; "Answering locally" only while the
 *       local model writes; "Thinking with Claude" while Claude does).
 *     · setAgentState is wrapped: the state line, and the Screen panel's live
 *       mark while computer_use runs. What the agent does is drawn in the
 *       conversation itself by index.html (turnLive / turnFold), not here.
 *     · Heartbeat ticker v1: 8s crossfade of live facts from /api/agent/pulse
 *       (fallback: /api/recorder + /api/foryou), a 6px EKG dot blipping on each
 *       recorder event. Visibility + view gated.
 *
 * INVARIANTS honoured here: the approval path (streamJob's d.state==='approval'
 * -> /api/chat/approve) is UNTOUCHED and un-bypassable; nothing here contains
 * an approval control; the brain badge + hero are DISPLAY-ONLY; no emoji (all
 * glyphs are plain currentColor line SVG). Discrete motion goes through the motion
 * runtime, HA() (docs/plans/motion-system-2026-10.md 8.10): the ticker
 * crossfade is exit('fadeOut') then enter('fade') with no timer, the EKG blip
 * is a spring(), and the Record rail's 3 s poll runs inside quiet(). Either
 * reduce switch, a hidden window or a closed panel gives the end state at
 * once. The bead's pulse stays CSS (frozen by the reduced-motion block below);
 * only the Claude-dialogues sheet still uses the legacy animate()+SPRING.
 */
(function () {
  "use strict";
  if (typeof document === "undefined") return;          // headless import guard
  if (window.__auxAgent) return;                         // idempotent
  window.__auxAgent = true;

  // ---- shims so the render harness can eval this file without index.html ---
  var $ = (typeof window.$ === "function")
    ? window.$ : function (id) { return document.getElementById(id); };
  var esc = (typeof window.esc === "function")
    ? window.esc : function (s) {
      return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
      });
    };
  // index.html's animate() is a top-level `const` (Motion One wrapper) — bare
  // accessible to later classic scripts but NOT a window property. Capture the
  // bare global (real motion); only fall back to a noop when truly absent (e.g.
  // the headless harness). Named agAnimate so it never shadows the bare global.
  var agAnimate;
  try { agAnimate = (typeof animate === "function") ? animate : null; } catch (e) { agAnimate = null; }
  if (!agAnimate && typeof window.animate === "function") agAnimate = window.animate;
  if (!agAnimate) agAnimate = function () { return null; };
  // The motion runtime (docs/plans/motion-system-2026-10.md 8.10). index.html's
  // HA() — aux_anim.js's window.HermesAnim, or its instant ANIM_NULL — is a
  // top-level const like animate(), so it is looked up by name, per call. The
  // runtime reads BOTH reduce switches live (the in-app one too, which the
  // REDUCE below never saw), skips a hidden window and keeps quiet() calls
  // still. A harness with neither gets AG_NULL: every call lands at once.
  var AG_H = { done: true, finished: Promise.resolve(), cancel: function () {}, finish: function () {} };
  var AG_NULL = {
    quiet: function (fn) { return fn(); },
    enter: function () { return AG_H; },
    spring: function () { return AG_H; },
    exit: function (t, p, done) { if (typeof done === "function") done(); return AG_H; }
  };
  function anim() {
    try { if (typeof HA === "function") { var a = HA(); if (a) return a; } } catch (e) {}
    return window.HermesAnim || AG_NULL;
  }
  var SPRING = (typeof window.SPRING === "string")
    ? window.SPRING : "cubic-bezier(.22,1,.36,1)";
  var REDUCE = (typeof window.REDUCE !== "undefined")
    ? window.REDUCE
    : (typeof matchMedia === "function"
      && matchMedia("(prefers-reduced-motion:reduce)").matches);

  function relTime(ts) {
    if (typeof window.relTime === "function") return window.relTime(ts);
    var s = (Date.now() / 1000 - ts);
    if (s < 90) return "just now";
    if (s < 3600) return Math.max(1, Math.round(s / 60)) + "m ago";
    if (s < 86400) return Math.round(s / 3600) + "h ago";
    return Math.round(s / 86400) + "d ago";
  }

  // ==========================================================================
  // plain line glyphs in currentColor (stroke only, no tinted fill). NO emoji.
  // Rendered inside <svg viewBox="0 0 24 24"> with the shared stroke grammar.
  // ==========================================================================
  var AGLY = {
    // header/tab: a plain line icon like the Hub tab's (no tint, no dot)
    agent: '<circle cx="12" cy="12" r="8.4"/><circle cx="12" cy="12" r="2.5"/>',
    // rail tabs
    record: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="12" cy="12" r="3"/>',
    screen: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
    pulse: '<path d="M3 12h4l2.5-6 4 13 2.5-7H21" fill="none"/>',
    panel: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M15 4v16"/>',
    bridge: '<path d="M4 15a5 5 0 0 1 5-5M20 15a5 5 0 0 0-5-5" fill="none"/><circle cx="12" cy="10" r="2"/><path d="M3 18h18"/>',
    tool: '<circle cx="12" cy="12" r="8.4"/><path d="M12 8v4l3 2"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    chevron: '<polyline points="9 6 15 12 9 18"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>'
  };
  function svg(name, cls) {
    return '<svg class="ic ' + (cls || "") + '" viewBox="0 0 24 24" fill="none" '
      + 'stroke="currentColor" stroke-width="1.5" stroke-linecap="round" '
      + 'stroke-linejoin="round">' + (AGLY[name] || AGLY.tool) + "</svg>";
  }

  // the page area (.stage) at which the panel has room beside the chat; the CSS
  // (UNDOCKED, index.html's hermesRoom) and railNarrow() both read it
  var RAIL_DOCK = 1050;
  var UNDOCKED = ':where(.stage[data-room~="' + (RAIL_DOCK - 1) + '"]) ';

  // ==========================================================================
  // one-time CSS — everything the Agent page needs, isolated under #view-agent
  // ==========================================================================
  function injectCss() {
    if ($("agent-css")) return;
    var s = document.createElement("style");
    s.id = "agent-css";
    s.textContent = [
      /* Claude is named, not coloured: no clay token, no stripe, no glow.
         A deep answer is marked by its muted label ("Claude · deep"). */

      /* the view fills the page area: the conversation, and the panel when it is open */
      "#view-agent{position:relative;display:flex;gap:0;min-height:0;flex:1;min-width:0}",
      "#view-agent[hidden]{display:none!important}",

      /* ---------- the conversations, in the sidebar's slot ---------- */
      /* (its rows, search and columns are index.html's .chatside rules) */
      /* The list owns the leftover height and keeps a floor of about four
         rows; the sections below it give way and scroll first, down to
         SIDE_MIN (fitSide()). Its clip edge fades out instead of cutting a row
         in half over a heading; a row the keyboard reaches stops above it. */
      "#agent-side #cs-convos{flex:1 1 0;min-height:min(168px,26vh);padding-bottom:20px;"
        + "-webkit-mask-image:linear-gradient(to bottom,#000 calc(100% - 20px),transparent);"
        + "mask-image:linear-gradient(to bottom,#000 calc(100% - 20px),transparent)}",
      "#agent-side #cs-tools,#agent-side #cs-ai{flex:0 1 auto;min-height:0;overflow-y:auto}",
      "#agent-side :is(#cs-convos,#cs-tools,#cs-ai){scroll-padding-bottom:20px}",
      "#agent-side #cs-tools{flex-shrink:9}",
      /* one opened by hand where there is no room for it: all of it, and the
         column scrolls */
      "#agent-side :is(#cs-tools,#cs-ai).whole{flex:none;max-height:none!important}",
      "#agent-side #chat-side:has(>.whole){margin:0 -8px;padding:0 8px;overflow:hidden auto;overscroll-behavior:contain}",
      "#agent-side :is(#cs-tools,#cs-ai)[data-more]{-webkit-mask-image:linear-gradient(to bottom,#000 calc(100% - 20px),transparent);"
        + "mask-image:linear-gradient(to bottom,#000 calc(100% - 20px),transparent)}",
      /* figures under their heading's words (x=52) */
      "#agent-side #cs-ai{padding:0 8px 8px 44px}",
      /* Tools / Local AI: collapsible section headers (real buttons) */
      ".chatside .cs-sechd{display:flex;align-items:center;gap:10px;width:100%;min-height:32px;flex:none;"
        + "margin:0;padding:4px 8px 4px 22px;border:0;border-top:1px solid var(--hairline);border-radius:0;"
        + "background:none;color:var(--muted);font:inherit;font-size:12px;font-weight:500;"
        + "text-transform:none;letter-spacing:0;text-align:left;cursor:pointer;"
        + "transition-property:color;transition-duration:var(--d-micro,150ms);transition-timing-function:ease-out}",
      "#chat-side .cs-sechd:hover{color:var(--ink);background:none;border-color:var(--hairline);transform:none}",
      "#chat-side .cs-sechd:active{scale:none}",
      "#chat-side .cs-sechd:focus-visible{outline-offset:-2px}",
      ".chatside .cs-sechd .chev{width:12px;height:12px;flex:none;stroke-width:1.5;"
        + "transition-property:transform;transition-duration:var(--d-micro,150ms);transition-timing-function:var(--press,ease-out)}",
      '.chatside .cs-sechd[aria-expanded="true"] .chev{transform:rotate(90deg)}',
      "#chat-side #cs-tools[hidden],#chat-side #cs-ai[hidden]{display:none}",
      "@media (prefers-reduced-motion:reduce){.chatside .cs-sechd,.chatside .cs-sechd .chev{transition:none}}",
      ":root[data-reduce] .chatside :is(.cs-sechd,.cs-sechd .chev){transition:none}",

      "#agent-center{flex:1;min-width:0;display:flex;flex-direction:column;min-height:0}",
      "#agent-stream{flex:1;min-height:0;display:flex;justify-content:center;overflow:hidden}",
      "#agent-stream .chatcol{flex:1;max-width:none;width:100%;min-width:0;min-height:0;display:flex;opacity:1}",
      "#agent-stream .chatcol .chat{flex:1;height:100%}",
      /* the conversation is this page's reading text: one step up from the
         13px of the app's own words, in the column's measure (.chat) */
      "#agent-stream .bubble{max-width:80%;font-size:14px;line-height:22px}",
      "#agent-stream .bubble.bot{max-width:100%}",
      "#agent-stream .bubble .md :is(h1,h2,h3,h4,h5,h6){font-size:14px;line-height:22px}",
      "#agent-stream .composer textarea{font-size:14px}",

      /* ---------- the page's strip ---------- */
      /* The conversation's name, which opens its one menu, and at the right
         what cannot wait for a click (#ag-note). The strip leaves its last 40px
         to the button that ends the page's top row, #ag-railbtn. */
      "#agent-bar{flex:none;gap:16px;margin:0;padding-right:40px}",
      "#ag-name{position:relative;flex:0 1 auto;min-width:0}",
      "#ag-name .pstrip-t{display:flex;min-width:0}",
      /* the name's first letter stands where every page's name does */
      "#ag-title{position:relative;display:block;flex:0 1 auto;min-width:0;max-width:440px;margin:0 0 0 -8px;padding:0 24px 0 8px;"
        + "border:0;border-radius:var(--radius-sm,8px);background:transparent;color:var(--ink);font:inherit;line-height:28px;text-align:left;"
        + "white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      '#ag-title:hover,#ag-title[aria-expanded="true"]{background:var(--chip)}',
      '#ag-title::after{content:"";position:absolute;right:10px;top:10px;width:5px;height:5px;box-sizing:content-box;'
        + "border:solid var(--muted);border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}",
      "#ag-name .cs-rename{width:min(360px,60vw);height:28px;min-height:28px;box-sizing:border-box;margin:0 0 0 -8px;padding:0 7px;"
        + "font:inherit;border-radius:var(--radius-sm,8px)}",
      /* paused or not answering (the model row says so while the sidebar is
         beside the page, the panel's foot while that is), or an approval in
         another conversation, or in this one while its card is scrolled away */
      "#ag-note{display:flex;align-items:center;gap:8px;flex:none;margin-left:auto;font-size:12px;line-height:20px;color:var(--muted);white-space:nowrap}",
      "#ag-note[hidden]{display:none}",
      '#ag-note::before{content:"";width:8px;height:8px;flex:none;box-sizing:border-box;border-radius:50%;background:var(--warn)}',
      '#ag-note[data-note="paused"]::before{background:transparent;border:1.5px solid var(--warn)}',
      '#ag-note[data-note="offline"]::before{background:var(--bad)}',
      ':root:is([data-side="open"],[data-panel]) #ag-note:is([data-note="paused"],[data-note="offline"]){display:none}',
      "#ag-note button{padding:0 8px;margin:0 -8px 0 -4px;border:0;border-radius:var(--radius-sm,8px);background:transparent;color:var(--ink);font-size:12px;font-weight:500}",
      "#ag-note button:hover{background:var(--chip)}",

      /* ---------- the activity panel ---------- */
      /* Record, Screen, Pulse, and at its foot what the assistant is doing now.
         Closed until it is asked for. Beside the chat it is a second column on
         the page's own ground behind a hairline; a page area under RAIL_DOCK
         has no room for that, and the same node opens over the right edge. In
         both its tabs stand on the strip's line and its button in the corner
         where it always is. The ground is its own, not a hole: the chat passes
         behind it while a column slides. So the page's bar has to go on in it:
         the same surface and hairline, in its top --strip-h. */
      "#agent-rail{display:none;flex:none;flex-direction:column;width:336px;min-height:0;box-sizing:border-box}",
      "#view-agent #agent-rail{background:linear-gradient(var(--hairline),var(--hairline)) 0 calc(var(--strip-h) - 1px)/100% 1px no-repeat,"
        + "linear-gradient(var(--glass),var(--glass)) 0 0/100% var(--strip-h) no-repeat,var(--ground);border:0;border-left:1px solid var(--hairline);border-radius:0;box-shadow:none;"
        + "margin:0 0 -12px 16px;padding:0 0 12px 15px}",
      "#view-agent:where([data-panel]) #agent-rail{display:flex}",
      ":root[data-panel]{--panel-w:352px}",
      UNDOCKED + "#view-agent #agent-rail{display:none}",
      UNDOCKED + "#view-agent #agent-rail.open{display:flex;position:absolute;z-index:20;top:0;right:-16px;bottom:0;width:min(352px,calc(100% + 32px));"
        + "margin:0 0 -12px;padding:0 16px 12px 15px;background:var(--raised);box-shadow:var(--float-shadow)}",
      /* over a card that waits it lies on all of it: never on Deny alone */
      UNDOCKED + "#view-agent:has(#msgs .approval) #agent-rail.open{width:calc(100% + 32px)}",
      /* its button: the page's last one on the strip's line, over the panel */
      ".railbtn{position:absolute;z-index:21;top:calc(var(--strip-mid) - 14px);right:0;display:inline-flex;align-items:center;justify-content:center;"
        + "width:28px;height:28px;min-height:28px;padding:0;border:0;border-radius:var(--radius-sm,8px);background:transparent;color:var(--muted)}",
      ".railbtn:hover{background:var(--chip);color:var(--ink)}",
      ".railbtn:focus-visible{outline-offset:-2px}",
      ".railbtn .ic{width:16px;height:16px}",
      /* what goes on behind a closed panel: this turn uses the screen */
      '.railbtn[data-cue][aria-expanded="false"]::after{content:"";position:absolute;top:2px;right:2px;width:6px;height:6px;border-radius:50%;background:var(--iris)}',

      /* ---------- what it is doing now: the panel's foot ---------- */
      "#agent-hero{flex:none;display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:4px 8px;margin:8px 0 0;padding:12px 4px 0;"
        + "border-top:1px solid var(--hairline)}",
      "#agent-hero .sig{width:16px;height:16px;flex:none;position:relative;display:flex;align-items:center;justify-content:center}",
      /* The state bead (the product's signature, drawn the same way wherever
         the model's state is shown): awake a solid 8px --ink dot, asleep a
         hollow 1.5px --muted ring, paused a hollow --warn ring, while a turn
         really runs (or the model is starting) a solid --iris dot that
         pulses, and an approval waiting a still --warn dot. */
      '#agent-hero .sig::before{content:"";width:8px;height:8px;border-radius:50%;box-sizing:border-box;'
        + "background:var(--ink);border:0 solid transparent;"
        + "transition-property:background-color,border-color;transition-duration:var(--d-micro,150ms);transition-timing-function:var(--ease-out,ease-out)}",
      '#agent-hero[data-model="asleep"] .sig::before{background:transparent;border:1.5px solid var(--muted)}',
      '#agent-hero[data-model="paused"] .sig::before{background:transparent;border:1.5px solid var(--warn)}',
      /* offline: the model server is down although nothing put it to sleep or
         paused it — the model row's solid --bad dot, drawn the same here */
      '#agent-hero[data-model="offline"] .sig::before{background:var(--bad);border:0 solid transparent}',
      '#agent-hero[data-model="starting"] .sig::before,#agent-hero[data-sig="local"] .sig::before,'
        + '#agent-hero[data-sig="deep"] .sig::before,#agent-hero[data-sig="acting"] .sig::before'
        + "{background:var(--iris);border:0 solid transparent;animation:agBead 1.6s var(--ease-out,ease-out) infinite alternate}",
      '#agent-hero[data-sig="await"] .sig::before{background:var(--warn);border:0 solid transparent;animation:none}',
      "@keyframes agBead{from{opacity:1}to{opacity:.4}}",
      /* the first line: bead, state word, and the read-out at its right; its
         sentence, the ticker's fact and the context count stand under the word */
      "#agent-hero .state{display:contents}",
      "#agent-hero .state .s1{font-size:13px;font-weight:500;line-height:20px;color:var(--ink);letter-spacing:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      "#agent-hero .state .say{grid-column:2/4;grid-row:2;min-width:0}",
      "#agent-hero .state .s2{font-size:12px;line-height:20px;color:var(--muted);overflow-wrap:anywhere;text-wrap:pretty}",
      "#agent-hero .state .s2:empty{display:none}",
      /* an approval waits: the detail is the way to it, here or in another
         conversation */
      "#agent-hero .state .s2 button{position:relative;display:inline;min-height:0;padding:0;border:0;border-radius:4px;"
        + "background:none;box-shadow:none;font:inherit;color:var(--ink);cursor:pointer;"
        + "text-decoration:underline;text-decoration-color:var(--faint);text-underline-offset:3px}",
      "#agent-hero .state .s2 button:hover{background:none;text-decoration-color:currentColor}",
      '#agent-hero .state .s2 button::after{content:"";position:absolute;inset:-12px -8px}',
      /* with no speed measured there is nothing the word and the ticker have
         not said */
      "#agent-hero .state .s2.idle{display:none}",
      "#agent-hero #ctx-chip{grid-column:2/4;grid-row:3;justify-self:start}",

      /* ---------- brain read-out (DISPLAY-ONLY) ---------- */
      /* A read-out never takes a control's shape: one line of muted text.
         It reads "Local model" unless a model is really answering: "Answering
         locally" or "Thinking with Claude" (syncBrainText). The
         halves stay in the DOM (ids and hooks); only the engaged one is
         shown. No track, plate, dot, glow or loop. */
      ".brainbadge{grid-column:3;grid-row:1;position:relative;"
        + "font-size:12px;line-height:20px;font-weight:400;color:var(--muted);cursor:default;user-select:none;"
        + "white-space:nowrap;font-variant-numeric:tabular-nums}",
      ".brainbadge .thumb,.brainbadge .bd{display:none}",
      /* the panel over the page lies on the composer's Stop: here it is again */
      "#ag-stop{display:none;grid-column:3;grid-row:1;height:28px;min-height:28px;margin:-4px 0;padding:0 10px;gap:8px;font-size:12px;border-radius:var(--radius-sm,8px)}",
      UNDOCKED + "#agent-rail.open #ag-stop:not([hidden]){display:inline-flex}",
      UNDOCKED + "#agent-rail.open #ag-stop:not([hidden])~.brainbadge{display:none}",
      /* ...and it stays put: the foot keeps one height while a turn runs, whatever the line says */
      UNDOCKED + "#agent-rail.open:has(#ag-stop:not([hidden])) #ag-s2{display:block;height:20px;white-space:nowrap}",
      UNDOCKED + "#agent-rail.open:has(#ag-stop:not([hidden])) #ag-s2:not(.go){overflow:hidden;text-overflow:ellipsis}",
      UNDOCKED + "#agent-rail.open:has(#ag-stop:not([hidden])) #ag-s2.idle{visibility:hidden}",
      UNDOCKED + '#agent-rail.open:has(#ag-stop:not([hidden])) #agent-hero[data-sig="await"] #agent-ticker{display:flex;visibility:hidden}',
      /* a row that was not there when Stop came waits until it is gone (stopHolds) */
      UNDOCKED + '#agent-rail.open #agent-hero[data-late~="chip"] #ctx-chip{display:none}',
      UNDOCKED + '#agent-rail.open #agent-hero[data-late~="talks"] .deepbtn{display:none}',
      "#ag-stop .ic{width:12px;height:12px}#ag-stop .ic rect{fill:currentColor;stroke:none}",
      '#ag-stop[aria-disabled="true"]{color:var(--faint);cursor:default}',
      ".brainbadge .half{display:none;color:var(--muted)}",
      ".brainbadge.local .half.l,.brainbadge.deep .half.d{display:inline}",

      "#agent-stream .msgs{position:relative}",

      /* ---------- right rail (stubs, filled in B5) ---------- */
      /* the panel's switch, on the strip's line and clear of the page's button
         at its end: words alone, the open one on a --chip plate */
      "#agent-rail .railtabs{display:flex;gap:2px;margin:calc(var(--strip-mid) - 14px) 36px 10px -8px;padding:0;flex:none}",
      // over the whole page the tabs are its top row: the window's buttons and the sidebar's are at its left
      ":root:not([data-side=\"open\"]) " + UNDOCKED + "#view-agent:has(#msgs .approval) #agent-rail.open .railtabs{margin-left:calc(var(--strip-room) - 8px)}",
      "#agent-rail .railtabs b{font-size:13px;font-weight:500;color:var(--muted);"
        + "padding:0 12px;height:28px;box-sizing:border-box;border-radius:var(--radius-sm,8px);"
        + "cursor:pointer;display:inline-flex;align-items:center;gap:8px;position:relative;"
        + "transition-property:background-color,color;transition-duration:150ms;"
        + "transition-timing-function:var(--ease-out,ease-out)}",
      "#agent-rail .railtabs b:hover{color:var(--ink)}",
      "#agent-rail .railtabs b.on{color:var(--ink);background:var(--chip)}",
      /* the plate is 28px, the target 36: as far as the window's drag band is cut (aux_window.js PAD) */
      '#agent-rail .railtabs b::after{content:"";position:absolute;inset:-4px -1px}',
      "#agent-rail .railtabs b .udot{position:absolute;top:2px;right:4px;width:6px;height:6px;border-radius:50%;background:var(--iris);display:none}",
      "#agent-rail .railpane{flex:1;min-height:0;overflow-y:auto}",
      /* more below: it fades there, as the sidebar's sections do (scrollCue) */
      "#agent-rail .railpane[data-more]{-webkit-mask-image:linear-gradient(to bottom,#000 calc(100% - 20px),transparent);"
        + "mask-image:linear-gradient(to bottom,#000 calc(100% - 20px),transparent)}",
      "#agent-rail .railpane[hidden]{display:none}",
      "#agent-rail .railstub{font-size:12px;color:var(--muted);padding:16px 4px;text-align:center;line-height:1.5}",
      /* Screen rail compose card ("Give the agent a Mac task") is live: it was
         hidden and unwired here while #view-desktop, the only place it worked,
         became unreachable (B26). aux_desktop's wireCompose drives it. */
      /* Tall enough for the whole placeholder: at the rail's width it is four
         lines of 13px x 1.5 plus 10px padding and the border, and 54px cut it
         off mid-line (visual audit V07). */
      "#agent-rail .desk-compose textarea{min-height:100px}",
      /* V07: in the 296px rail "On-screen activity" and its caption do not fit
         one line; the title broke in two beside a cramped caption. The caption
         takes its own line, indented to the title text (16px icon + 8px gap). */
      "#agent-rail #desk-tl-card .desk-h{flex-wrap:wrap;row-gap:0}",
      "#agent-rail #desk-tl-card .desk-h .desk-note{flex-basis:100%;margin-left:24px}",
      /* V07: the empty states are sized for the full-width Desktop view; in the
         rail they pushed the compose card and "Send to agent" below the fold. */
      "#agent-rail .desk-preview{min-height:120px}",
      "#agent-rail .desk-empty{padding:16px 12px}",
      "#agent-rail #recorder-card{border:none;background:transparent;box-shadow:none}",
      // the card is .glass, so inside the (already glass) rail it painted a
      // second blur and its own sheen: a lighter grey slab next to the dark
      // panels. In the rail it is the rail's own surface, nothing on top.
      "#agent-rail #recorder-card{-webkit-backdrop-filter:none;backdrop-filter:none}",
      "#agent-rail #recorder-card::before,#agent-rail #recorder-card::after{display:none}",
      // The header and the body share ONE 4px inset. They were 2px and 14px,
      // which put the header icon 12px left of the filter row (outdented to
      // the rail edge) and spent 24px of a 296px rail on empty padding. The
      // row layout itself (two lines when the card is narrow) is
      // aux_recorder's own rule, not a rail override any more.
      // In the rail the head is a rail label, not a card head: the rail-label
      // style of "Conversations" in the sidebar (13px/500 --ink), no fixed
      // 44px row and no hairline box under it (the card-head rule's).
      "#agent-rail #recorder-card>h2{font-size:13px;font-weight:500;letter-spacing:0;text-transform:none;color:var(--ink);"
        + "height:auto;min-height:0;border-bottom:0;padding:8px 4px 0}",
      // The card has no corners here, so nothing clips its count (V07) and the
      // count ends where the times under it do. The rows' own 4px stands
      // outside the inset: every pane has its glyphs in one column, its words
      // in the next (24px on), and the foot's two follow.
      "#agent-rail #recorder-card{border-radius:0}",
      "#agent-rail #recorder-card>.body{padding:8px 4px 12px}",
      "#agent-rail #rec-list{margin-left:-4px;margin-right:-4px}",
      "#agent-rail .rec-dayhd{gap:12px}",                       // a 12px chevron, the words where the rows have theirs
      "#agent-rail .rec-retain{margin-left:-4px;margin-right:-4px;padding-left:4px;padding-right:4px}",
      "#agent-rail .desk-card{margin-bottom:8px}",
      /* Screen pane: its three sections are the rail's own surface, divided by
         hairlines (they were three bordered cards inside the rail panel), and
         only the pane's main action (Send to agent) keeps the accent fill */
      "#agent-rail .desk-card{background:transparent;border:0;border-radius:0;box-shadow:none;margin:0;"
        + "-webkit-backdrop-filter:none;backdrop-filter:none}",
      "#agent-rail .desk-card::before,#agent-rail .desk-card::after{display:none}",
      "#agent-rail .desk-card+.desk-card{border-top:1px solid var(--hairline)}",
      "#agent-rail .desk-card>.body{padding:12px 4px 16px}",
      "#agent-rail .desk-card:first-child>.body{padding-top:8px}",   // every pane begins on one line
      "#agent-rail .desk-h{font-size:13px;font-weight:500;gap:8px}",
      "#agent-rail .desk-h>.ic{color:var(--muted);width:16px;height:16px}",
      "#agent-rail .desk-h .desk-note{font-size:12px;color:var(--muted);font-weight:400}",
      /* the Agent page's one filled primary is the composer's Send, so the
         rail's Capture now and Send to agent are default buttons here */
      "#agent-rail #desk-cap,#agent-rail #desk-send{background:var(--field);color:var(--ink);border-color:var(--field-edge);font-weight:500}",
      "#agent-rail #desk-cap:hover,#agent-rail #desk-send:hover{background:var(--chip);color:var(--ink);border-color:var(--field-edge);filter:none}",
      "#agent-rail .desk-preview{border-radius:var(--radius-sm);border:0;background:var(--glass-2)}",
      "#agent-rail .desk-empty{color:var(--muted);font-size:12px}",
      "#agent-rail .desk-compose textarea{background:var(--field);border-color:var(--field-edge);border-radius:var(--radius-sm,8px)}",
      /* the Pulse feed (renderPulseRail): flat rows, a plain glyph, a muted time */
      "#agent-rail .pl-row{display:flex;gap:8px;padding:8px 4px;border-bottom:1px solid var(--hairline);align-items:flex-start}",
      "#agent-rail .pl-row:last-child{border-bottom:0}",
      "#agent-rail .pl-ic{color:var(--muted);flex:none;margin-top:2px;display:inline-flex}",
      "#agent-rail .pl-ic .ic{width:16px;height:16px}",
      "#agent-rail .pl-main{min-width:0;flex:1}",
      "#agent-rail .pl-gist{font-size:13px;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      "#agent-rail .pl-when{font-family:var(--mono);font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}",
      /* a still 6px dot on the Screen tab in a turn that uses the screen (no glow, no loop) */
      '#agent-rail .railtabs b[data-rail="screen"].live .udot{display:block}',

      /* The pages are Hub, Agent and Settings. Console and Desktop are panes
         of the Agent page's rail: their tabs stay in the DOM for setView. */
      "#tab-console,#tab-desktop{display:none!important}",

      /* ---------- Deep-thinking affordance + Claude-dialogue viewer ---------- */
      /* the last row of the panel's foot, a list row like the sidebar's */
      ".deepbtn{display:none;grid-column:1/4;grid-row:4;align-items:center;gap:8px;font-size:13px;font-weight:400;"
        + "margin:0 -8px;padding:0 8px;height:32px;min-height:32px;border-radius:var(--radius-sm,8px);cursor:pointer;color:var(--muted);"
        + "background:transparent;border:0;font-variant-numeric:tabular-nums}",
      ".deepbtn:hover{background:var(--chip);color:var(--ink)}",
      ".deepbtn.show{display:flex}",
      ".deepbtn .ic{width:16px;height:16px}",
      "#ag-deep{position:fixed;inset:0;z-index:60;display:none;align-items:center;justify-content:center;"
        + "background:var(--scrim);backdrop-filter:blur(3px)}",
      "#ag-deep.open{display:flex}",
      "#ag-deep .dsheet{width:min(680px,92vw);max-height:82vh;display:flex;flex-direction:column;"
        + "border-radius:16px;padding:16px 20px;overflow:hidden;background:var(--raised);box-shadow:var(--float-shadow)}",
      "#ag-deep .dhead{display:flex;align-items:center;gap:8px;font-size:16px;font-weight:500;color:var(--ink);margin-bottom:4px}",
      "#ag-deep .dhead .ic{width:16px;height:16px;color:var(--muted)}",
      "#ag-deep .dsub{font-size:12px;color:var(--muted);margin-bottom:12px}",
      /* close: the shared 32x32 icon button, top-right */
      "#ag-deep .dclose{margin-left:auto;cursor:pointer;color:var(--muted);background:none;border:none;padding:0;"
        + "width:32px;height:32px;min-height:32px;border-radius:var(--radius-sm,8px);display:inline-flex;align-items:center;justify-content:center;flex:none}",
      "#ag-deep .dclose:hover{background:var(--chip);color:var(--ink)}",
      "#ag-deep .dclose .ic{width:16px;height:16px}",
      "#ag-deep .dlist{overflow-y:auto;min-height:0;display:flex;flex-direction:column;gap:8px}",
      ".dcall{border:1px solid var(--hairline);border-radius:var(--radius-sm);background:var(--glass-2);overflow:hidden}",
      // a <button> (R2-39): undo the global button chrome, keep the row look;
      // the focus ring sits inside because .dcall clips (overflow:hidden)
      ".dcall .dc-head{display:flex;align-items:center;gap:8px;padding:8px 12px;cursor:pointer;width:100%;"
        + "border:0;border-radius:0;background:none;color:inherit;font:inherit;text-align:left}",
      ".dcall .dc-head:hover{transform:none;color:inherit}",
      ".dcall .dc-head:focus-visible{outline-offset:-2px}",
      "#ag-deep .dcall .dc-head:active{scale:none}",
      ".dcall .dc-task{font-size:13px;font-weight:500;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;min-width:0}",
      ".dcall .dc-model{font-size:12px;font-weight:500;line-height:16px;padding:2px 8px;border-radius:var(--radius-xs,6px);flex:none;"
        + "background:var(--chip);color:var(--muted)}",
      ".dcall .dc-meta{font-size:12px;color:var(--muted);flex:none;font-variant-numeric:tabular-nums}",
      ".dcall .dc-body{display:none;border-top:1px solid var(--hairline);padding:12px;font-size:13px;line-height:20px}",
      ".dcall.open .dc-body{display:block}",
      ".dcall .dc-k{font-size:12px;font-weight:500;color:var(--muted);margin:2px 0 4px}",
      ".dcall .dc-q{color:var(--muted);white-space:pre-wrap;margin-bottom:10px}",
      ".dcall .dc-a{color:var(--ink);white-space:pre-wrap}",
      ".dcall.err .dc-model{background:color-mix(in srgb,var(--bad) 12%,transparent);color:var(--bad-ink,var(--bad))}",

      /* on-demand escalate button under a bot reply + the deep-answer card */
      ".esc-row{margin-top:8px}",
      ".esc-row[hidden]{display:none}",   // master switch off — see escSyncButtons
      /* "Ask Claude" under a reply: a quiet ghost control whose glyph takes the
         text colour. A suggested one reads in --ink. */
      ".esc-btn{display:inline-flex;align-items:center;gap:8px;font-size:12px;font-weight:500;cursor:pointer;"
        + "padding:0 8px;min-height:28px;border-radius:var(--radius-xs);color:var(--muted);background:transparent;"
        + "border:1px solid transparent}",
      ".esc-btn:hover{background:var(--chip);color:var(--ink);border-color:transparent}",
      ".esc-btn .ic{width:16px;height:16px;color:inherit}",
      /* the muted label ("Claude · <model>") is the only mark that this
         answer came from Claude: no stripe, glow or tint */
      ".deepcard{margin-top:12px;border:1px solid var(--hairline);"
        + "border-radius:var(--radius-sm);background:var(--glass-2);overflow:hidden}",
      ".deepcard .dk-head{display:flex;align-items:center;gap:8px;padding:8px 16px;border-bottom:1px solid var(--hairline)}",
      ".deepcard .dk-head .ic{width:16px;height:16px;color:var(--muted)}",
      ".deepcard .dk-lab{font-size:12px;font-weight:500;color:var(--muted)}",
      ".deepcard .dk-meta{margin-left:auto;font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}",
      ".deepcard .dk-body{padding:12px 16px;font-size:13px;line-height:20px;color:var(--ink)}",
      /* a suggested escalation reads in --ink; no tinted plate */
      ".esc-btn.suggest{color:var(--ink)}",
      ".deepcard.err .dk-lab{color:var(--bad-ink,var(--bad))}",
      ".deepcard.err .dk-head .ic{color:var(--bad)}",

      /* ---------- heartbeat ticker ---------- */
      /* Its blip beats under the bead, its fact stands with the words. While an
         approval waits it is gone: its facts ("nothing needs you right
         now") would contradict the line above it. */
      "#agent-ticker{position:relative;display:flex;align-items:center;gap:14px;height:20px;width:max-content;max-width:calc(100% + 22px);"
        + "margin-left:-22px;padding-left:4px;font-size:12px;color:var(--muted);cursor:pointer;overflow:hidden;box-sizing:border-box}",
      '#agent-hero[data-sig="await"] #agent-ticker{display:none}',
      "#agent-ticker:hover .tk-txt{color:var(--ink)}",
      /* the Pulse blip: a quiet separator dot that blips on a new recorder
         event. It no longer carries the model's state (green / grey / red):
         the state bead at the start of the line is the one glyph for that */
      "#agent-ticker .ekg{width:4px;height:4px;border-radius:50%;background:var(--faint);flex:none;box-shadow:none}",
      /* Local AI shows figures only; the model's state is the sidebar's model
         row and the strip. A row with no figure goes, and one line says why
         when there is none at all (aiStateNote). */
      "#chat-side .cs-ai-row.ag-nodata,#chat-side .cs-ai-row.ag-nodata+.cs-ai-membar{display:none}",
      "#chat-side .cs-ai-note{font-size:12px;line-height:16px;color:var(--muted);padding:4px 0;text-wrap:pretty}",
      /* no opacity transition: the crossfade is HA().exit/enter, and a CSS
         transition would chase every inline opacity the runtime writes */
      "#agent-ticker .tk-txt{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",

      /* reduced motion: freeze the bead */
      "@media (prefers-reduced-motion:reduce){#agent-hero .sig::before{animation:none!important}}"
    ].join("\n");
    (document.head || document.documentElement).appendChild(s);
  }

  // ==========================================================================
  // B1 — the shell markup
  // ==========================================================================
  function buildShell() {
    if ($("view-agent")) return;
    var stage = document.querySelector(".stage");
    if (!stage) return;
    injectCss();

    var v = document.createElement("div");
    v.id = "view-agent";
    v.setAttribute("role", "tabpanel");
    v.hidden = true;
    v.innerHTML =
      '<div id="agent-center">'
      + '  <div id="agent-bar" class="pstrip">'
      + '    <div id="ag-name"><h2 class="pstrip-t"><button type="button" id="ag-title"></button></h2></div>'
      + '    <div id="ag-note" role="status" hidden></div>'
      + '  </div>'
      + '  <div id="agent-stream"></div>'
      + '</div>'
      + '<button type="button" class="railbtn" id="ag-railbtn" aria-label="Activity and undo" title="Activity and undo" '
      + 'aria-expanded="false" aria-controls="agent-rail">' + svg("panel") + '</button>'
      + '<div id="agent-rail" data-slide role="region" aria-label="Activity and undo">'
      + '  <div class="railtabs" role="tablist" aria-label="Activity and undo">'
      + '    <b data-rail="record" class="on" role="tab" id="ag-railtab-record" aria-controls="rail-record" aria-selected="true" tabindex="0">Record<span class="udot"></span></b>'
      + '    <b data-rail="screen" role="tab" id="ag-railtab-screen" aria-controls="rail-screen" aria-selected="false" tabindex="-1">Screen<span class="udot"></span></b>'
      + '    <b data-rail="pulse" role="tab" id="ag-railtab-pulse" aria-controls="rail-pulse" aria-selected="false" tabindex="-1">Pulse<span class="udot"></span></b>'
      + '  </div>'
      + '  <div class="railpane" data-rail="record" id="rail-record" role="tabpanel" aria-labelledby="ag-railtab-record"><div class="railstub">Loading the Flight Recorder…</div></div>'
      + '  <div class="railpane" data-rail="screen" id="rail-screen" role="tabpanel" aria-labelledby="ag-railtab-screen" hidden><div class="railstub">Loading the Screen panel…</div></div>'
      + '  <div class="railpane" data-rail="pulse" id="rail-pulse" role="tabpanel" aria-labelledby="ag-railtab-pulse" hidden><div class="railstub" id="ag-pulse-stub">The autonomous feed — what the agent did while you were away.</div></div>'
      + '  <div id="agent-hero" data-sig="idle">'
      + '    <div class="sig"></div>'
      + '    <div class="state"><div class="s1" id="ag-s1">Watching</div>'
      + '      <div class="say"><div class="s2 idle" id="ag-s2">' + IDLE_LINE + '</div>'
      + '      <div id="agent-ticker" title="Open the Pulse feed"><span class="ekg" id="ag-ekg"></span>'
      + '        <span class="tk-txt" id="ag-tick">On watch — nothing needs you right now</span></div></div></div>'
      + '    <button class="deepbtn" id="ag-deepbtn" title="See the full dialogues the agent had with Claude">'
      + svg("bridge") + '<span id="ag-deepbtn-t">Claude dialogues</span></button>'
      + '    <button type="button" id="ag-stop" title="Stop this reply" aria-label="Stop" hidden>'
      + '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3"/></svg>Stop</button>'
      + '    ' + brainBadgeHtml()
      + '  </div>'
      + '</div>';
    stage.appendChild(v);
    // the conversation's menu (index.html) hangs under its name
    if ($("chat-menu")) {
      $("ag-name").appendChild($("chat-menu"));
      if (typeof window.pageMenu === "function") window.pageMenu($("ag-title"), $("chat-menu"), window.chatMenuFill);
    }
    v.querySelectorAll(".railpane").forEach(function (p) {
      if (typeof window.scrollCue === "function") window.scrollCue(p, false);
    });
    // a card that waits may have scrolled out of sight
    if ($("msgs")) $("msgs").addEventListener("scroll", function () {
      try { syncNote(); } catch (e) {}
    }, { passive: true });

    // Claude-dialogue viewer overlay (display-only; read-only transcript list)
    var dm = document.createElement("div");
    dm.id = "ag-deep";
    dm.innerHTML =
      '<section class="dsheet glass" role="dialog" aria-modal="true" aria-label="Claude dialogues">'
      + '<div class="dhead">' + svg("bridge") + 'Claude dialogues'
      + '<button class="dclose" id="ag-deep-x" aria-label="Close">' + svg("close") + '</button></div>'
      + '<div class="dsub">Every time the agent escalated to Claude — the exact question it asked and Claude\'s full response. Display only.</div>'
      + '<div class="dlist" id="ag-deep-list"><div class="railstub">No deep escalations yet.</div></div>'
      + '</section>';
    (document.body || document.documentElement).appendChild(dm);
    dm.addEventListener("click", function (e) { if (e.target === dm) closeDeep(); });
    var dx = $("ag-deep-x"); if (dx) dx.addEventListener("click", closeDeep);
    var db = $("ag-deepbtn"); if (db) db.addEventListener("click", openDeep);
    // E89 + S2 seam: index.html's OVL registry now lists this sheet too (its
    // isOpen reads the .open class), so its document handler, which runs
    // first, takes Esc/Tab for it and adds the modal focus pull-back; this
    // handler stands down on a key already taken (defaultPrevented) and is
    // kept for a page without the registry. A context menu opened over the
    // sheet still gets the first Esc.
    if (!document.__agDeepKeys) {
      document.__agDeepKeys = true;
      document.addEventListener("keydown", onDeepKey);
    }

    // rail tab switching (local, no view change)
    var tabs = v.querySelectorAll(".railtabs b");
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener("click", function () {
        openRail(this.getAttribute("data-rail"));
      });
    }
    wireRailKeys(v.querySelector(".railtabs"));
    $("agent-ticker").addEventListener("click", function () {
      var t = v.querySelector('.railtabs b[data-rail="pulse"]');
      if (t) t.click();
    });
    $("ag-stop").addEventListener("click", function () { $("stopbtn").click(); });    // one Stop (index.html syncStop)
    if (typeof MutationObserver === "function")
      new MutationObserver(stopHolds).observe($("ag-stop"), { attributes: true, attributeFilter: ["hidden"] });
    wireRailPanel();
  }

  // The panel's foot stands on the window's bottom edge, so a row that comes
  // into it lifts Stop from under the pointer. While Stop is there the foot
  // keeps the rows it had: the context chip (aux_context.js) and the way to the
  // Claude dialogues show themselves whenever their number arrives, and one that
  // is new is named here for the CSS to hold back until the turn is over.
  function stopHolds() {
    var hero = $("agent-hero"), chip = $("ctx-chip");
    if ($("ag-stop").hidden) { hero.removeAttribute("data-late"); return; }
    if (hero.hasAttribute("data-late")) return;
    hero.setAttribute("data-late", [!chip || chip.hidden ? "chip" : "",
      $("ag-deepbtn").classList.contains("show") ? "" : "talks"].join(" ").trim());
  }

  // ---- the activity panel ---------------------------------------------------
  // One node, one button, two ways to stand. Beside the chat, where the page
  // area has RAIL_DOCK px or more, it is there or not by the owner's last
  // choice: _panel, kept in localStorage as {open}; closed when there is none.
  // In less room it opens over the page (.open), never by itself and not
  // stored: a press outside closes it again. The page area is .stage, the box
  // whose data-room the CSS reads; the sidebar changes it as well as the window.
  // Esc, focus on opening and focus back over the page come from index.html's
  // OVL list (its entry reads the .open class and presses the button); the same
  // steps here are for a page without that list, and stand down when it already
  // did them.
  var PANEL_KEY = "hermes_panel", _panel = false;
  try { _panel = JSON.parse(localStorage.getItem(PANEL_KEY)).open === true; } catch (e) {}
  var _railWas = false;                // it was open over the page when it docked
  function railNarrow() {
    var s = document.querySelector(".stage"), w = s ? s.getBoundingClientRect().width : 0;
    return w > 0 && Math.round(w) < RAIL_DOCK;
  }
  function railPanelOpen() { var r = $("agent-rail"); return !!r && r.classList.contains("open"); }
  function panelShown() { return railNarrow() ? railPanelOpen() : _panel; }
  function flag(el, name, on) { if (el) { if (on) el.setAttribute(name, ""); else el.removeAttribute(name); } }
  // what the page and the button say about it
  function syncPanel() {
    var b = $("ag-railbtn"), on = panelShown(), live = _cuLive && !on;
    flag($("view-agent"), "data-panel", _panel);
    flag(document.documentElement, "data-panel", _panel && _parked && !railNarrow());   // the toast's middle
    if (!b) return;
    var l = "Activity and undo" + (live ? ". This turn uses the screen" : "");
    b.setAttribute("aria-expanded", on ? "true" : "false");
    b.setAttribute("aria-label", l); b.title = l;
    flag(b, "data-cue", live);
  }
  function keepPanel(open) {
    _panel = open;
    try { localStorage.setItem(PANEL_KEY, JSON.stringify({ open: open })); } catch (e) {}
  }
  function giveFocus(el) {
    if (!el) return;
    if (window.hermesSide && window.hermesSide.focus) window.hermesSide.focus(el);
    else { try { el.focus({ preventScroll: true }); } catch (e) {} }
  }
  // beside the chat: the column makes room, and both slide (hermesSide.slide)
  function dockPanel(open) {
    _railWas = false;
    if (_panel === open) return;
    var inside = $("agent-rail").contains(document.activeElement);
    keepPanel(open);
    if (_parked && window.hermesSide && window.hermesSide.slide) window.hermesSide.slide(syncPanel);
    else syncPanel();
    if (!open && inside) giveFocus($("ag-railbtn"));
  }
  // open it, on `name` or on the tab it was left on; what a pane shows is loaded
  // then, and not while it is closed
  function showPanel(name) {
    openRail(name || $("agent-rail").querySelector(".railtabs b.on").getAttribute("data-rail"));
    if (railNarrow()) openRailPanel(); else dockPanel(true);
  }
  function openRailPanel() {
    var r = $("agent-rail");
    if (!r || railPanelOpen()) return;
    delete r.dataset.kept;
    r.classList.add("open");
    syncPanel();
    try { anim().enter(r, "fade"); } catch (e) {}
    giveFocus(r.querySelector('.railtabs b[tabindex="0"]'));
  }
  function closeRailPanel(giveBack) {
    var r = $("agent-rail");
    _railWas = false;
    if (!r || !railPanelOpen()) return;
    var a = document.activeElement, inside = !a || a === document.body || r.contains(a);
    r.classList.remove("open");
    if (giveBack && r.dataset.kept) keepPanel(false);      // the one that stood beside the chat: closed is closed
    syncPanel();
    if (giveBack && inside) giveFocus($("ag-railbtn"));
  }
  // The page area crossed RAIL_DOCK (the window, or the sidebar opening or
  // closing). Wider: one that is open over the page now stands beside the chat,
  // same tab, same focus. Narrower: it is over the page again if it was, or if
  // the owner's focus is in it; otherwise it folds away behind its button.
  function railCross() {
    var r = $("agent-rail"), a = document.activeElement;
    if (!r || !_parked) return;
    if (!railNarrow()) {
      if (railPanelOpen()) { _railWas = true; r.classList.remove("open"); delete r.dataset.kept; keepPanel(true); }
    } else if (_panel && !railPanelOpen() && (_railWas || (a && r.contains(a)))) {
      r.dataset.kept = "1";            // OVL: do not take the focus this time
      r.classList.add("open");
    }
    syncPanel();
  }
  function wireRailPanel() {
    var b = $("ag-railbtn"), stage = document.querySelector(".stage"), narrow = null;
    if (b) b.addEventListener("click", function () {
      if (!panelShown()) showPanel();
      else if (railNarrow()) closeRailPanel(true);
      else dockPanel(false);
    });
    // over the page a press outside closes it (what it lands on still gets it);
    // the button toggles by itself, the sidebar only changes the room or lies
    // over both, and a menu or sheet opened from the panel is not outside
    document.addEventListener("pointerdown", function (e) {
      var t = e.target;
      if (!(railPanelOpen() || _railWas) || !t || !t.closest) return;
      if (t.closest("#agent-rail,#ag-railbtn,#side-toggle,#side,#side-scrim,.ctxmenu,#wpop,#ag-deep,#toast")) return;
      _railWas = false;
      closeRailPanel(false);
    });
    if (stage && typeof ResizeObserver === "function") new ResizeObserver(function () {
      var n = railNarrow();
      if (n === narrow) return;
      narrow = n;
      railCross();
    }).observe(stage);
    syncPanel();
  }

  function brainBadgeHtml() {
    return '<div class="brainbadge local" id="ag-brain" role="img" '
      + 'aria-label="Local model" title="Local model — display only">'
      + '<span class="thumb"></span>'
      + '<span class="half l"><span class="bd"></span><span id="ag-brain-l">Local model</span></span>'
      + '<span class="half d"><span class="bd"></span><span id="ag-brain-d">Thinking with Claude</span></span>'
      + '</div>';
  }

  // ==========================================================================
  // B1 — retab: add the Agent tab between Hub and Settings
  // ==========================================================================
  function addTab() {
    if ($("tab-agent")) return;
    var seg = document.querySelector(".seg");
    if (!seg) return;
    var b = document.createElement("b");
    b.id = "tab-agent";
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", "false");
    b.title = "Agent";
    b.innerHTML = svg("agent") + '<span class="lbl">Agent</span>';
    var mind = $("tab-mind");           // insert BETWEEN Hub and Settings(=mind)
    if (mind && mind.parentNode === seg) seg.insertBefore(b, mind);
    else seg.appendChild(b);
    b.onclick = function () { if (typeof window.setView === "function") window.setView("agent"); };
    wireSegKeys(seg);
  }

  // --------------------------------------------------------------------------
  // keyboard for the pages (C93). The tabs are <b role=tab>, which nothing
  // could focus. A tablist with a roving tabindex: the active tab is the one
  // Tab stop, the arrows/Home/End move between the VISIBLE tabs (Console and
  // Desktop are hidden by CSS), Enter/Space switch. Manual activation:
  // switching to Agent re-parents the chat, so it does not happen on every
  // arrow press.
  // --------------------------------------------------------------------------
  function segTabs() {
    var seg = document.querySelector("header .seg") || document.querySelector(".seg");
    if (!seg) return [];
    return Array.prototype.filter.call(seg.querySelectorAll('[role="tab"]'), function (t) {
      return t.offsetParent !== null;               // display:none tabs have none
    });
  }
  function syncSegTabs() {
    var seg = document.querySelector("header .seg") || document.querySelector(".seg");
    if (!seg) return;
    var all = seg.querySelectorAll('[role="tab"]'), vis = segTabs(), on = null, i;
    for (i = 0; i < vis.length; i++) if (vis[i].classList.contains("on")) on = vis[i];
    on = on || vis[0] || null;
    for (i = 0; i < all.length; i++) all[i].tabIndex = (all[i] === on) ? 0 : -1;
  }
  function onSegKey(e) {
    var t = e.target;
    if (!t || !t.getAttribute || t.getAttribute("role") !== "tab") return;
    var tabs = segTabs(), i = tabs.indexOf(t), n = -1, k = e.key;
    if (k === "Enter" || k === " " || k === "Spacebar") {
      e.preventDefault();
      if (e.repeat) return;                     // a held key switches once
      try { t.click(); } catch (x) {}
      syncSegTabs();
      try { t.focus(); } catch (x) {}
      return;
    }
    if (i < 0) return;
    if (k === "ArrowRight" || k === "ArrowDown") n = (i + 1) % tabs.length;
    else if (k === "ArrowLeft" || k === "ArrowUp") n = (i - 1 + tabs.length) % tabs.length;
    else if (k === "Home") n = 0;
    else if (k === "End") n = tabs.length - 1;
    if (n < 0) return;
    e.preventDefault();
    for (var j = 0; j < tabs.length; j++) tabs[j].tabIndex = (j === n) ? 0 : -1;
    try { tabs[n].focus({ focusVisible: true }); } catch (x) {}
  }
  function wireSegKeys(seg) {
    if (!seg || seg.__segKeys) return;
    seg.__segKeys = true;
    seg.addEventListener("keydown", onSegKey);
    // focus leaving the switcher puts the Tab stop back on the active tab
    seg.addEventListener("focusout", function (e) {
      var to = e && e.relatedTarget;
      if (!to || !seg.contains(to)) syncSegTabs();
    });
    syncSegTabs();
  }

  // ==========================================================================
  // B1 — re-parent the live chat DOM in/out of the Agent page
  // ==========================================================================
  var _orig = { chatcol: null, chatcolNext: null, deck: null };
  var _parked = false;

  function snapshotOrigin() {
    if (_orig.deck) return;
    _orig.deck = document.querySelector(".deck");
    var cc = document.querySelector(".chatcol");
    if (cc) { _orig.chatcol = cc; _orig.chatcolNext = cc.nextSibling; }
  }

  // Moving #msgs in the document resets its scroll, and the chat is moved every
  // time the owner leaves this page or comes back: note where they were reading
  // (setView, before the page is hidden) and put them back there. An approval
  // that is waiting comes first: its buttons are what they came back for.
  var _seen = null;
  function onScreenSession() {                     // index.html's top-level `session`
    try { return typeof session === "undefined" ? null : session; } catch (e) { return null; }
  }
  function saveScroll() {
    var m = $("msgs"); if (!m) return;
    _seen = { sess: onScreenSession(), top: m.scrollTop,
              end: chatAtEnd() };
  }
  // the waiting card's buttons, if one waits in the conversation shown
  function toApproval() {
    var m = $("msgs"), ap = m && m.querySelector(".approval");
    if (ap) m.scrollTop = Math.max(0, m.scrollTop + ap.getBoundingClientRect().bottom - m.getBoundingClientRect().bottom + 12);
    return !!ap;
  }
  function restoreScroll() {
    var m = $("msgs"); if (!m) return;
    var was = _seen; _seen = null;
    if (toApproval()) return;
    m.scrollTop = was && !was.end && was.sess === onScreenSession() ? was.top : m.scrollHeight;
  }

  function enterAgent() {
    snapshotOrigin();
    if (_parked) return;
    var stream = $("agent-stream");
    if (_orig.chatcol && stream) stream.appendChild(_orig.chatcol);
    document.documentElement.setAttribute("data-agentview", "1");
    _parked = true;
    syncPanel();
    try { if (typeof window.renderChatSide === "function") window.renderChatSide(); } catch (e) {}
    try { if (typeof window.chatTitle === "function") window.chatTitle(); } catch (e) {}
    try { if (panelShown() && !$("rail-record").hidden) mountRecordRail(); } catch (e) {}
    try { restoreScroll(); } catch (e) {}
    try { if (typeof toastPlace === "function") toastPlace(); } catch (e) {}
    startAgentPolls();
  }

  function exitAgent() {
    if (!_parked) return;
    // return the chat DOM to the deck at its exact original position (unshown
    // there: the Hub and Settings have no chat column).
    if (_orig.chatcol && _orig.deck) {
      if (_orig.chatcolNext && _orig.chatcolNext.parentNode === _orig.deck)
        _orig.deck.insertBefore(_orig.chatcol, _orig.chatcolNext);
      else _orig.deck.appendChild(_orig.chatcol);
    }
    document.documentElement.removeAttribute("data-agentview");
    try { if (typeof toastPlace === "function") toastPlace(); } catch (e) {}
    _parked = false;
    closeRailPanel(false);
    syncPanel();
    stopAgentPolls();
  }

  // ==========================================================================
  // the sidebar's Tools / Local AI sections: collapsible (D)
  // ==========================================================================
  // index.html's #chat-side labels them with static <div class="cs-lab">s.
  // Each becomes a real <button aria-expanded aria-controls> over its section
  // (same text, a chevron), once. An owner's choice is remembered; anything
  // unreadable in storage is simply the default: Local AI open, Tools
  // COLLAPSED (the same actions are in the composer's + menu and the
  // conversation list needs the height).
  var SIDE_KEY = "hermes_agent_side";
  var SIDE_SECS = [{ name: "tools", body: "cs-tools", label: "Tools", open: false },
                   { name: "ai", body: "cs-ai", label: "Local AI", open: true }];
  function sideState() {
    var o = {};
    try {
      var v = JSON.parse(localStorage.getItem(SIDE_KEY) || "null");
      if (v && typeof v === "object" && !Array.isArray(v))
        SIDE_SECS.forEach(function (sec) { if (typeof v[sec.name] === "boolean") o[sec.name] = v[sec.name]; });
    } catch (e) { o = {}; }
    return o;
  }
  function saveSide(o) { try { localStorage.setItem(SIDE_KEY, JSON.stringify(o)); } catch (e) {} }
  function sideWants(sec, st) { return Object.prototype.hasOwnProperty.call(st, sec.name) ? st[sec.name] : sec.open; }
  // In a short window the list's floor leaves the sections next to nothing (8px
  // of Local AI at 492px). A section that cannot show SIDE_MIN of itself is
  // folded behind its heading, unstored, until there is room again. The one the
  // owner opened by hand is shown whatever the room is: then the column scrolls.
  var SIDE_MIN = 64, _pressed = null, _sideRo = null;
  function fitSide() {
    var side = $("chat-side"), list = $("cs-convos"), st = sideState(), room, on, top;
    if (!side || !list || !side.clientHeight) return;           // closed, or another page
    top = side.scrollTop;
    on = SIDE_SECS.filter(function (sec) { return $(sec.body) && $("cs-" + sec.name + "-hd") && sideWants(sec, st); });
    on.forEach(function (sec) { $(sec.body).classList.remove("whole"); $(sec.body).hidden = false; });
    room = list.offsetHeight - (parseFloat(getComputedStyle(list).minHeight) || 0) - Math.max(0, side.scrollHeight - side.clientHeight);
    on.forEach(function (sec) { room += $(sec.body).offsetHeight; });
    on.sort(function (a, b) { return (b.name === _pressed) - (a.name === _pressed); });
    on.forEach(function (sec) {
      var body = $(sec.body), hd = $("cs-" + sec.name + "-hd"), need = Math.min(body.scrollHeight, SIDE_MIN), fits = need <= room, show = fits || sec.name === _pressed;
      if (show) room -= need;
      else if (body.contains(document.activeElement)) { try { hd.focus({ preventScroll: true }); } catch (e) {} }
      body.classList.toggle("whole", show && !fits);
      body.hidden = !show;
      hd.setAttribute("aria-expanded", show ? "true" : "false");
    });
    side.scrollTop = top;
  }
  function upgradeSideSections() {
    var st = sideState();
    if (!_sideRo && typeof ResizeObserver === "function" && $("chat-side")) { _sideRo = new ResizeObserver(fitSide); _sideRo.observe($("chat-side")); }
    SIDE_SECS.forEach(function (sec) {
      var body = $(sec.body);
      if (!body) return;
      var hd = $("cs-" + sec.name + "-hd");
      if (!hd) {
        var lab = body.previousElementSibling;
        if (!lab || !lab.classList || !lab.classList.contains("cs-lab")) return;
        hd = document.createElement("button");
        hd.type = "button";
        hd.id = "cs-" + sec.name + "-hd";
        hd.className = "cs-lab cs-sechd";
        hd.setAttribute("aria-controls", sec.body);
        hd.innerHTML = svg("chevron", "chev") + '<span class="t">'
          + esc((lab.textContent || "").trim() || sec.label) + "</span>";
        lab.parentNode.replaceChild(hd, lab);
        hd.addEventListener("click", function () { toggleSide(sec, hd); });
        // cut short by the list's floor: fade there, as the list does
        try { if (typeof window.scrollCue === "function") window.scrollCue(body, false); } catch (e) {}
        if (_sideRo) _sideRo.observe(body);      // its content came, or grew a line
      }
      var open = sideWants(sec, st);
      hd.setAttribute("aria-expanded", open ? "true" : "false");
      body.hidden = !open;
    });
  }
  // the owner's click: flip in place (focus stays on the header — it is a
  // native button, Enter/Space are the browser's), remember it, and fade the
  // section in through the motion runtime (opacity only, never a height;
  // either reduce switch lands it at once)
  function toggleSide(sec, hd) {
    var open = hd.getAttribute("aria-expanded") !== "true";
    hd.setAttribute("aria-expanded", open ? "true" : "false");
    var body = $(sec.body);
    if (body) body.hidden = !open;
    var st = sideState();
    st[sec.name] = open;
    saveSide(st);
    _pressed = open ? sec.name : null;
    fitSide();
    if (open && body && body.classList.contains("whole")) $("chat-side").scrollTop = $("chat-side").scrollHeight;
    if (open && body) { try { anim().enter(body, "fade"); } catch (e) {} }
  }

  // ==========================================================================
  // B1 — wrap setView (add 'agent', alias old keys, migrate hermes_view)
  // ==========================================================================
  function normView(v) {
    if (v === "settings") return "mind";          // internal key stays 'mind'
    if (v === "console" || v === "desktop") return "agent";
    return v;
  }
  function wrapSetView() {
    if (window.__agentSetView) return;
    window.__agentSetView = true;
    var prev = window.setView;
    window.setView = function (raw) {
      var v = normView(raw);
      // aliased tabs open the panel on their pane (Console->Record, Desktop->Screen)
      var wantRail = raw === "console" ? "record" : raw === "desktop" ? "screen" : null;
      if (v === "agent") {
        ["view-hub", "view-mind", "view-console", "view-desktop"].forEach(function (id) {
          var e = $(id); if (e) e.hidden = true;
        });
        ["tab-hub", "tab-mind", "tab-console", "tab-desktop"].forEach(function (id) {
          var t = $(id); if (t) { t.classList.remove("on"); t.setAttribute("aria-selected", "false"); }
        });
        var va = $("view-agent"); if (va) va.hidden = false;
        var ta = $("tab-agent");
        if (ta) { ta.classList.add("on"); ta.setAttribute("aria-selected", "true"); }
        var hc = $("hubctl"); if (hc) hc.style.display = "none";
        try { localStorage.setItem("hermes_view", "agent"); } catch (e) {}
        if (window.hermesSide) { try { window.hermesSide.page("agent"); } catch (e) {} }
        enterAgent();
        if (wantRail) { try { showPanel(wantRail); } catch (e) {} }
        syncSegTabs();
        return;
      }
      // leaving Agent (or never in it): tear down our view, then delegate
      if (_parked) { try { saveScroll(); } catch (e) {} }   // a hidden box has no scroll to read
      var va2 = $("view-agent"); if (va2) va2.hidden = true;
      var ta2 = $("tab-agent");
      if (ta2) { ta2.classList.remove("on"); ta2.setAttribute("aria-selected", "false"); }
      exitAgent();
      if (typeof prev === "function") prev(v);
      syncSegTabs();
    };
  }

  // ==========================================================================
  // B2 — the state bead + state line + brain badge
  // ==========================================================================
  var agentBrain = "local";               // 'local' | 'deep' (from bridge poll)
  var _busy = false;                      // a turn runs somewhere in this window
  var _starting = false;                  // ...and it is still waking the model
  // Claude answers under way: job id (auto-routed) or "ask:<n>" (the button
  // under a reply) -> the line's detail. An auto-routed one outlives its turn.
  var _deepJobs = {}, _autoAt = 0;
  function deepDetail() { for (var k in _deepJobs) return _deepJobs[k]; return null; }

  function setSigil(state) {               // idle | local | deep | acting | await
    var h = $("agent-hero"); if (!h) return;
    h.setAttribute("data-sig", state);
  }
  // a null label keeps the word; the detail is always written, so a sentence
  // never outlives the state it belonged to
  // `go`: the detail is a button that does this (the same element from one poll
  // to the next, so it keeps the focus)
  var IDLE_LINE = "Ask, or just watch — your assistant is on watch";
  function setStateLine(label, detail, go) {
    var s1 = $("ag-s1"), s2 = $("ag-s2"), d = detail == null ? "" : String(detail);
    if (s1 && label != null && s1.textContent !== label) s1.textContent = label;
    var b = s2 && s2.querySelector("button");
    if (s2 && (s2.textContent !== d || !b !== !go)) {
      s2.textContent = go ? "" : d;
      s2.classList.toggle("go", !!go);
      b = null;
      if (go) {
        b = document.createElement("button");
        b.type = "button";
        b.textContent = d;
        s2.appendChild(b);
      }
    }
    if (b) b.onclick = go;
    if (s2) s2.classList.toggle("idle", d === IDLE_LINE);
    // the slim status line may hide or cut the sentence: it rides on the
    // state word as a tooltip too
    if (s1 && s1.title !== d) s1.title = d;
  }

  // The tool call that runs in the winning turn, as [what is done, on what], in
  // the words the conversation uses (index.html stepSay); null when none runs.
  // Free status strings ("thinking…", "writing…") are not tool names.
  function busyStep(txt) {
    var w = null;
    try { w = window.hermesTurns().winner; } catch (e) {}
    if (w && w.step) return [txt, w.step.detail || ""];
    var m = /^using\s+(\S+)/i.exec(String(txt)); if (!m) return null;
    var name = "Using " + m[1].replace(/_/g, " ");
    try { name = stepDoing(stepSay({ tool: m[1], label: name })); } catch (e) {}
    return [name, ""];
  }

  // the poll's own words for a card that waits, and nothing that only mentions
  // one ("an approval timed out unanswered — the command was not run")
  function isApproval(txt) { return /^\s*waiting for approval\s*$/i.test(String(txt)); }
  // the conversation the line speaks for, when it is not the one shown
  function winnerAway() {
    try {
      var w = window.hermesTurns().winner, here = onScreenSession();
      return w && w.session && here && w.session !== here ? w.session : null;
    } catch (e) { return null; }
  }
  // Go there. The line is redrawn once that conversation is shown, so the focus
  // goes to its message box, not to the page body.
  function openAway(sid) {
    if (typeof window.hermesOpenConversation !== "function") return;
    Promise.resolve(window.hermesOpenConversation(sid)).then(function (ok) {
      if (ok === false) return;
      try { refreshBusy(); } catch (e) {}
      var i = $("input");
      if (i) i.focus({ preventScroll: true });
    }, function () {});
  }
  // the card of this conversation, when it waits where the owner cannot see it
  function cardAway() {
    var m = $("msgs"), c = m && m.querySelector(".approval");
    if (!c) return null;
    var a = c.getBoundingClientRect(), b = m.getBoundingClientRect();
    return a.bottom <= b.top || a.top >= b.bottom ? c : null;
  }
  function showCard() {
    var i = $("input");
    toApproval();
    syncNote();
    if (i) i.focus({ preventScroll: true });          // (the line is gone; never onto Approve)
  }
  // What cannot wait behind the panel's button, in the strip: an approval in
  // another conversation (a way there, the same element from one poll to the
  // next, so it keeps the focus) or out of sight in this one, and a model a
  // message will not reach. At every other time the strip has the
  // conversation's name only.
  var _note = "";
  function syncNote() {
    var n = $("ag-note"); if (!n) return;
    var asks = _busy && isApproval(_busyTxt), away = asks ? winnerAway() : null, st = modelState();
    if (asks && !away && cardAway()) away = "here";
    var kind = away ? "await" : !_busy && (st === "paused" || st === "offline") ? st : "";
    if (_note === kind + "|" + (away || "")) return;
    _note = kind + "|" + (away || "");
    n.hidden = !kind;
    n.setAttribute("data-note", kind);
    n.textContent = kind && !away ? IDLE_LABEL[st] : "";
    n.title = kind && !away ? idleDetail() : "";
    if (!away) return;
    var b = document.createElement("button");
    b.type = "button";
    b.textContent = away === "here" ? "Waiting for your approval" : "Waiting for approval in another conversation";
    b.onclick = away === "here" ? showCard : function () { openAway(away); };
    n.appendChild(b);
  }
  // the line again, for the conversation now on screen
  var _busyTxt = null;
  function refreshBusy() { if (_busy && _busyTxt != null) driveBusy(_busyTxt); }
  function driveHero(txt) {
    // txt is whatever setAgentState was called with. Keep the hero honest.
    var was = _busy + "|" + _starting;
    _busy = txt != null;
    _starting = _busy && /^waking\b/i.test(String(txt));
    _busyTxt = _busy ? String(txt) : null;
    if (!_busy) _asked = false;
    if (_busy) driveBusy(_busyTxt);
    else {
      // the turn is over. A Claude answer still under way says so again on its
      // next poll (hermesDeep), so nothing here can be left standing
      agentBrain = "local";
      for (var k in _deepJobs) if (k.indexOf("ask:") !== 0) delete _deepJobs[k];
      drawRest();
    }
    try { syncBrainText(); syncNote(); } catch (e) {}
    if (was !== _busy + "|" + _starting) { try { aiStateNote(); } catch (e) {} }
  }
  // no turn is running: Claude still thinking, else the model's own state
  function drawRest() {
    var d = deepDetail();
    if (d != null) { setSigil("deep"); setStateLine("Thinking with Claude", d); }
    else { setSigil("idle"); setStateLine(idleLabel(), idleDetail()); }
  }
  // a card comes up in this conversation: the panel does not lie over it
  var _asked = false;
  function uncover() {
    if (!railNarrow() || !railPanelOpen()) return;
    var inside = $("agent-rail").contains(document.activeElement);
    closeRailPanel(false);
    if (inside) giveFocus($("ag-railbtn"));
  }
  function driveBusy(txt) {
    if (!isApproval(txt)) _asked = false;
    if (_starting) { setSigil("local"); setStateLine(IDLE_LABEL.starting, "Loading the model"); return; }
    if (isApproval(txt)) {
      setSigil("await");
      var away = winnerAway();
      if (!away && !_asked) uncover();
      _asked = !away;
      setStateLine("Waiting for approval", away ? "in another conversation" : "an action needs your answer",
        away ? function () { openAway(away); } : function () { uncover(); toApproval(); });
      return;
    }
    var step = busyStep(txt);
    if (step) { setSigil("acting"); setStateLine(step[0], step[1]); return; }
    var deep = agentBrain === "deep";
    setSigil(deep ? "deep" : "local");
    if (/writ/i.test(txt)) setStateLine("Writing", deep ? "with Claude — deep" : "");
    // "thinking…" is the word itself, not a detail of it
    else setStateLine(deep ? "Thinking with Claude" : "Thinking", /^thinking\W*$/i.test(txt) ? "" : txt);
  }
  // The real state of the local model is index.html's own verdict
  // (hermesModelState), the one the model row draws. Without it, the same
  // answer from what the page already knows: agentPaused/agentIdle, and the
  // pill's `pdot off`. No poller here.
  function pillOffline() {
    try {
      var pd = $("p-model");
      return !!(pd && pd.classList && pd.classList.contains("off"));
    } catch (e) { return false; }
  }
  function modelState() {
    if (_starting) return "starting";              // this window's turn is waking it
    try {
      var v = typeof window.hermesModelState === "function" ? window.hermesModelState() : null;
      if (v && IDLE_LABEL[v]) return v;
    } catch (e) {}
    var p = false, i = false;
    try { p = (typeof agentPaused !== "undefined") && !!agentPaused; } catch (e) {}
    try { i = (typeof agentIdle !== "undefined") && !!agentIdle; } catch (e) {}
    return p ? "paused" : (i ? "asleep" : (pillOffline() ? "offline" : "awake"));
  }
  var IDLE_LABEL = { awake: "Watching", asleep: "Asleep", paused: "Paused", starting: "Starting", offline: "Offline" };
  function idleLabel() { return IDLE_LABEL[modelState()]; }
  // a ticker fact claiming "On watch" while the model sleeps or is paused
  // drops the claim: the banner right above already names the state, so the
  // line says only what the banner does not ("Nothing needs you right now")
  var ON_WATCH = "On watch — ";
  function stateFact(f) {
    var st = modelState();
    if (st === "awake" || typeof f !== "string" || f.indexOf(ON_WATCH) !== 0) return f;
    var rest = f.slice(ON_WATCH.length);
    return rest.charAt(0).toUpperCase() + rest.slice(1);
  }
  // refresh the idle line, the ticker dot and the Local AI note; only while
  // no turn is running (a busy or deep line is never overwritten)
  function refreshIdle() {
    var st = modelState();
    var tk = $("agent-ticker"); if (tk) tk.setAttribute("data-model", st);
    // the state bead on the presence line reads the same states
    var hh = $("agent-hero"); if (hh) hh.setAttribute("data-model", st);
    try { aiStateNote(); syncNote(); } catch (e) {}
    if (_busy || deepDetail() != null) return;
    setStateLine(idleLabel(), idleDetail());
    var el = $("ag-tick");
    // the line on screen now (one fact, or the one the crossfade left up)
    if (el) {
      var cur = el.textContent, f = stateFact(_tickFacts.length === 1 ? _tickFacts[0] : cur);
      // awake again with several facts: put back the "On watch" fact the
      // line was showing without its prefix
      if (st === "awake" && _tickFacts.length !== 1) {
        var all = _tickFacts.length ? _tickFacts : [ON_WATCH + "nothing needs you right now"];
        for (var i = 0; i < all.length; i++) {
          var tf = all[i];
          if (typeof tf === "string" && tf.indexOf(ON_WATCH) === 0 && tf !== cur) {
            var bare = tf.slice(ON_WATCH.length);
            if (cur === bare.charAt(0).toUpperCase() + bare.slice(1)) { f = tf; break; }
          }
        }
      }
      if (cur !== f) el.textContent = f;
    }
  }
  // Local AI rows (index.html's renderAIInfo writes them): a "—" figure is
  // hidden, and with neither speed nor first-reply time one line says when
  // they come. The model's state is not repeated here: the model row right
  // below and the strip say it.
  function aiStateNote() {
    var box = $("cs-ai"), tps = $("ai-tps"), ttft = $("ai-ttft");
    if (!box || !tps || !ttft) return;
    var none = 0;
    ["ai-tps", "ai-ttft", "ai-ram"].forEach(function (id) {
      var v = $(id), no = !!v && v.textContent === "—";
      if (v && v.parentNode && v.parentNode.classList) v.parentNode.classList.toggle("ag-nodata", no);
      if (no && id !== "ai-ram") none++;
    });
    var note = $("ag-ai-note");
    // one figure missing is not "no reply", and neither is a reply under way
    var txt = none === 2 && !_busy && modelState() !== "starting"
      ? "No reply measured yet — speed and first-reply time show after one" : "";
    if (!txt) { if (note) note.parentNode.removeChild(note); return; }
    if (!note) {
      note = document.createElement("div");
      note.className = "cs-ai-note"; note.id = "ag-ai-note";
      box.insertBefore(note, box.firstChild);
    }
    if (note.textContent !== txt) note.textContent = txt;
  }
  function watchAiRows() {
    if (typeof MutationObserver !== "function") return;
    var ids = ["ai-tps", "ai-ttft", "ai-ram"], mo = null;
    for (var i = 0; i < ids.length; i++) {
      var el = $(ids[i]); if (!el) continue;
      if (!mo) mo = new MutationObserver(function () { try { refreshIdle(); } catch (e) {} });
      mo.observe(el, { childList: true, characterData: true, subtree: true });
    }
    // the model row's dot class carries the offline verdict: follow it
    var pd = $("p-model");
    if (pd) {
      try {
        new MutationObserver(function () { try { refreshIdle(); } catch (e) {} })
          .observe(pd, { attributes: true, attributeFilter: ["class"] });
      } catch (e) {}
    }
  }

  function idleDetail() {
    var st = modelState();
    if (st === "asleep") return "The model is asleep — it wakes on your next message";
    if (st === "paused") return "The agent is paused — nothing runs until you resume it";
    if (st === "offline") return "The model is not answering";
    if (st === "starting") return "Loading the model";
    var el = $("ai-tps");
    var t = el ? el.textContent : "";
    return t && t !== "—" ? "Local model — " + t : IDLE_LINE;
  }

  // ---- brain badge poll (/api/claude/bridge) — DISPLAY-ONLY --------------
  var _brainTimer = null, _lastDeepTs = 0;
  // The read-out's words. "Answering locally" (and its speed) only while the
  // local model really thinks or writes: while a tool runs, an approval waits
  // or the model is starting it answers nothing. A question the router also
  // sent to Claude is said for as long as Claude has it. The aria-label always
  // says the same as the visible text.
  function syncBrainText() {
    var badge = $("ag-brain"), lbl = $("ag-brain-l"), h = $("agent-hero");
    var sig = h ? h.getAttribute("data-sig") : "", asking = deepDetail() != null;
    var works = _busy && !_starting && (sig === "local" || sig === "deep");
    var deep = _busy ? works && agentBrain === "deep" : asking;
    var text = "Local model";
    if (deep) text = "Thinking with Claude";
    else if (works) {
      var live = window.__liveTps;
      text = "Answering locally" + (asking ? "" : live != null ? " · " + live.toFixed(0) + " tok/s" : "");
    }
    if (_busy && !deep && asking) text += ", and asking Claude";
    if (lbl && !deep && lbl.textContent !== text) lbl.textContent = text;
    if (badge) {
      badge.classList.toggle("deep", deep);
      badge.classList.toggle("local", !deep);
      if (badge.getAttribute("aria-label") !== text) badge.setAttribute("aria-label", text);
    }
  }
  async function pollBrain() {
    var d = null;
    try { d = await (await fetch("/api/claude/bridge", { cache: "no-store" })).json(); } catch (e) { return; }
    if (!d || !d.ok) return;
    var recent = d.recent || [];
    var newest = recent.length ? recent[0] : null;
    var newestTs = newest && newest.ts ? newest.ts : 0;
    // "deep engaged" = the agent itself asked Claude during/just-before this
    // turn. The log also gets a line when an auto-routed answer comes back, and
    // when a background pass (it has a caller) asked: neither is this turn.
    var fresh = newestTs && (Date.now() / 1000 - newestTs) < 25 && !newest.caller && Date.now() - _autoAt > 30000;
    var deep = !!(fresh && _busy);
    if (deep && newestTs > _lastDeepTs) _lastDeepTs = newestTs;
    agentBrain = deep ? "deep" : "local";          // the turn's next poll redraws the line
    syncBrainText();
    // tooltip = routing reason + today's spend (honest, from the tail)
    var badge = $("ag-brain");
    if (badge) {
      var spend = d.recent_24h != null ? d.recent_24h : (recent.length);
      var why = newest && newest.reason ? newest.reason : "";
      badge.title = (deep ? "Thinking with Claude — deep" : "Local model — display only")
        + (why ? " · " + why : "")
        + " · Claude calls today: " + spend;
    }
  }

  // ==========================================================================
  // B2 — what follows the turns running in this window
  // ==========================================================================
  // The Screen panel is live from a turn's first computer_use that really runs
  // (not while the owner's answer to it is awaited) to the turn's end: between
  // two clicks it does not go out. index.html's turnSet() has the call that
  // runs (`step`); a dashboard from before the steps has the status only.
  var _turnJobs = {}, _screenJobs = {};
  function usesScreen(t) {
    if (t.approval) return false;
    return t.step ? t.step.tool === "computer_use" : /^using\s+computer_use\b/i.test(String(t.state));
  }
  function syncTurns(txt) {
    var all = [], live = {}, ended = false, i, j;
    try { all = (typeof window.hermesTurns === "function" && window.hermesTurns().all) || []; } catch (e) { all = []; }
    if (!all.length && txt != null) all = [{ job: "", state: txt, approval: isApproval(txt) }];
    for (i = 0; i < all.length; i++) live[all[i].job] = true;
    for (j in _turnJobs) if (!live[j]) { ended = true; delete _screenJobs[j]; }
    _turnJobs = live;
    all.forEach(function (t) { if (usesScreen(t)) _screenJobs[t.job] = true; });
    var on = all.some(function (t) { return _screenJobs[t.job]; });
    if (on !== _cuLive) screenLive(on);
    if (!all.length) _screenAutoSwitched = false;    // re-arm the one auto-switch for the next turn
    if (ended || txt == null) decorateEscalate();    // a reply is there: offer on-demand deep-think
  }

  // ==========================================================================
  // B2 — wrap setAgentState: the chat-poll status sink. This is where tool
  // activity and hero state are driven. The ORIGINAL always runs (fail open).
  // ==========================================================================
  function wrapAgentState() {
    if (window.__agentStateWrap) return;
    if (typeof window.setAgentState !== "function"
      && typeof setAgentState === "undefined") return;
    window.__agentStateWrap = true;
    var prev = (typeof window.setAgentState === "function")
      ? window.setAgentState : setAgentState;
    var wrapped = function (txt) {
      try { syncTurns(txt); } catch (e) { /* the state line and the original below still run */ }
      try { driveHero(txt); } catch (e) {}
      return prev.apply(this, arguments);           // original UNTOUCHED
    };
    try { window.setAgentState = wrapped; } catch (e) {}
    try { setAgentState = wrapped; } catch (e) {}
  }

  // ==========================================================================
  // B2 — heartbeat ticker v1 + EKG blip
  // ==========================================================================
  var _tickFacts = [], _tickIdx = 0, _tickTimer = null, _pulseTimer = null, _lastRecId = null;

  // three keyframes: a short tween (spring() runs 3+ frames as one), not a spring
  function blipEkg() {
    var d = $("ag-ekg"); if (!d || !panelShown()) return;
    anim().spring(d, { scale: [1, 1.5, 1] });
  }

  async function loadPulse() {
    if (!isAgentVisible()) return;
    var d = null;
    try { d = await (await fetch("/api/agent/pulse", { cache: "no-store" })).json(); } catch (e) {}
    if (d && d.ok) {
      _tickFacts = (d.facts && d.facts.length) ? d.facts : _tickFacts;
      var la = d.last_action;
      if (la && la.id != null && la.id !== _lastRecId) {
        if (_lastRecId !== null) blipEkg();          // new recorder event -> pulse
        _lastRecId = la.id;
      }
      window.__agentPulse = d;                        // Pulse rail reads this
      renderPulseRail();
    } else {
      await loadPulseFallback();                       // /api/agent/pulse absent
    }
    if (!_tickFacts.length) _tickFacts = ["On watch — nothing needs you right now"];
  }
  async function loadPulseFallback() {
    var facts = [];
    try {
      var r = await (await fetch("/api/recorder?limit=3", { cache: "no-store" })).json();
      var a = (r.actions || [])[0];
      if (a) {
        if (a.id !== _lastRecId) { if (_lastRecId !== null) blipEkg(); _lastRecId = a.id; }
        facts.push("Last action " + relTime(a.ts) + " — ran " + (a.tool || "tool")
          + (a.target && a.target !== "—" ? " " + a.target : ""));
      }
    } catch (e) {}
    try {
      var f = await (await fetch("/api/foryou", { cache: "no-store" })).json();
      var n = (f.moves || []).length;
      if (n) facts.push("Scanned your feeds · " + n + (n === 1 ? " move" : " moves") + " for you");
    } catch (e) {}
    if (facts.length) _tickFacts = facts;
  }

  function crossfade() {
    if (!isAgentVisible() || !_tickFacts.length) return;
    var el = $("ag-tick"); if (!el) return;
    _tickIdx = (_tickIdx + 1) % _tickFacts.length;
    var next = stateFact(_tickFacts[_tickIdx]);
    if (el.textContent === next) return;          // one fact: nothing changes, nothing moves
    if (!panelShown()) { el.textContent = next; return; }   // the line stands in the closed panel
    // out, swap the words, in — no timer. The fade-in starts once the exit has
    // fully ended: its clean-up puts the element's inline opacity back and
    // releases it from Motion, which would undo a fade-in started inside done.
    // A cancelled exit never swapped the words, so it fades nothing in.
    var A = anim(), swapped = false;
    var h = A.exit(el, "fadeOut", function () { el.textContent = next; swapped = true; });
    Promise.resolve(h && h.finished).then(function () { if (swapped) anim().enter(el, "fade"); });
  }

  function renderPulseRail() {
    var pane = document.querySelector('#agent-rail .railpane[data-rail="pulse"]');
    if (!pane || pane.hidden) return;
    var d = window.__agentPulse;
    if (!d || !d.events || !d.events.length) return;
    var h = "";
    for (var i = 0; i < Math.min(30, d.events.length); i++) {
      var e = d.events[i];
      var ic = e.source === "watchtower" ? "screen" : e.source === "foryou" ? "pulse" : "record";
      h += '<div class="pl-row">'
        + '<span class="pl-ic">' + svg(ic) + '</span>'
        + '<div class="pl-main"><div class="pl-gist" title="' + esc(e.gist) + '">' + esc(e.gist) + '</div>'
        + '<div class="pl-when">' + esc(e.rel || "") + '</div></div></div>';
    }
    pane.innerHTML = h;
  }

  // ==========================================================================
  // B5 — fold Console (Record) and Desktop (Screen) into the right rail.
  // Reuse the existing renderers/state; never rewrite them.
  // ==========================================================================
  function t12(ts) {
    if (!ts) return "";
    try {
      return new Date(ts * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true });
    } catch (e) { return ""; }
  }

  // the dialogues go back weeks: today's by the clock, older ones with their date
  function callWhen(ts) {
    var d = ts ? new Date(ts * 1000) : null, n = new Date();
    if (!d || isNaN(d.getTime())) return "";
    if (d.toDateString() === n.toDateString()) return t12(ts);
    var o = { month: "short", day: "numeric" };
    if (d.getFullYear() !== n.getFullYear()) o.year = "numeric";
    return d.toLocaleDateString("en-US", o) + ", " + t12(ts);
  }

  // switch the rail to a named pane (and lazily mount it)
  // keyboard for the rail tabs (C96.2) — the same roving-tabindex pattern as
  // the page tabs (wireSegKeys, C93): the active tab is the one Tab
  // stop, ArrowLeft/Right/Up/Down/Home/End move focus, Enter/Space switch
  // (manual activation: Screen fetches on open, so arrows must not).
  function railTabs(list) {
    return list ? Array.prototype.slice.call(list.querySelectorAll('[role="tab"]')) : [];
  }
  function syncRailTabs(list) {
    var tabs = railTabs(list), on = null, i;
    for (i = 0; i < tabs.length; i++) if (tabs[i].classList.contains("on")) on = tabs[i];
    on = on || tabs[0] || null;
    for (i = 0; i < tabs.length; i++) {
      tabs[i].tabIndex = (tabs[i] === on) ? 0 : -1;
      tabs[i].setAttribute("aria-selected", tabs[i] === on ? "true" : "false");
    }
  }
  function onRailKey(e) {
    var t = e.target;
    if (!t || !t.getAttribute || t.getAttribute("role") !== "tab") return;
    var tabs = railTabs(this), i = tabs.indexOf(t), n = -1, k = e.key;
    if (i < 0) return;
    if (k === "Enter" || k === " " || k === "Spacebar") {
      e.preventDefault();
      if (e.repeat) return;                     // a held key switches once
      try { t.click(); } catch (x) {}
      try { t.focus(); } catch (x) {}
      return;
    }
    if (k === "ArrowRight" || k === "ArrowDown") n = (i + 1) % tabs.length;
    else if (k === "ArrowLeft" || k === "ArrowUp") n = (i - 1 + tabs.length) % tabs.length;
    else if (k === "Home") n = 0;
    else if (k === "End") n = tabs.length - 1;
    if (n < 0) return;
    e.preventDefault();
    for (var j = 0; j < tabs.length; j++) tabs[j].tabIndex = (j === n) ? 0 : -1;
    try { tabs[n].focus({ focusVisible: true }); } catch (x) {}
  }
  function wireRailKeys(list) {
    if (!list || list.__railKeys) return;
    list.__railKeys = true;
    list.addEventListener("keydown", onRailKey);
    // focus leaving the tab row puts the Tab stop back on the active tab
    list.addEventListener("focusout", function (e) {
      var to = e && e.relatedTarget;
      if (!to || !list.contains(to)) syncRailTabs(list);
    });
    syncRailTabs(list);
  }

  function openRail(name) {
    var v = $("view-agent"); if (!v) return;
    var bs = v.querySelectorAll(".railtabs b");
    for (var j = 0; j < bs.length; j++) {
      var on = bs[j].getAttribute("data-rail") === name;
      bs[j].classList.toggle("on", on);
      // clear the *unread* dot on activate, but NOT the red LIVE state (that is
      // owned by screenLive() while computer_use runs — CSS shows it via .live).
      if (on) { var ud = bs[j].querySelector(".udot"); if (ud) ud.style.display = ""; }
    }
    syncRailTabs(v.querySelector(".railtabs"));     // aria-selected + the one Tab stop
    var ps = v.querySelectorAll(".railpane");
    for (var k = 0; k < ps.length; k++) ps[k].hidden = ps[k].getAttribute("data-rail") !== name;
    if (name === "record") mountRecordRail();
    else if (name === "screen") mountScreenRail(true);
    else if (name === "pulse") renderPulseRail();
  }

  // ---- Record rail: relocate the existing Flight Recorder card -----------
  // aux_recorder's recEnsureCard() returns #recorder-card wherever it lives and
  // loadRecorder() repopulates it in place + keeps recState fresh (so detail/undo
  // keep working). We create it, move it into our pane once, then ride our poll.
  var _recMoved = false, _recTimer = null;
  function mountRecordRail() {
    var pane = $("rail-record"); if (!pane) return;
    if (typeof window.loadRecorder !== "function") {
      pane.innerHTML = '<div class="railstub">The flight recorder module is not loaded.</div>';
      return;
    }
    try { window.loadRecorder(); } catch (e) {}          // creates/updates #recorder-card
    var card = $("recorder-card");
    if (card && card.parentNode !== pane) { pane.innerHTML = ""; pane.appendChild(card); _recMoved = true; }
    if (!_recTimer) {
      _recTimer = setInterval(function () {
        if (!isAgentVisible() || !panelShown()) return;
        var rp = $("rail-record");
        if (!rp || rp.hidden) return;                     // only poll while shown
        // a repaint, not news: everything the recorder starts synchronously
        // here lands at once (8.10). Its rows paint after a fetch, outside
        // quiet(), so aux_recorder keys its own row entrance per id (8.11).
        try { anim().quiet(function () { return window.loadRecorder(); }); } catch (e) {}
        var c = $("recorder-card");
        if (c && c.parentNode !== rp) rp.appendChild(c);  // keep it home after any re-render
      }, 3000);
    }
  }

  // ---- Screen rail: render via aux_desktop's pure renderDesktop() ---------
  var _screenTimer = null, _screenBusy = false, _screenPinned = null, _screenLast = {};
  // An answer, or the last good one of its kind marked `failed`: a read that
  // failed is neither "no captures" nor "nothing recorded".
  async function screenRead(what) {
    var why = "the dashboard did not answer";
    try {
      var r = await fetch("/api/desktop/" + what, { cache: "no-store" });
      why = "not available";
      var j = await r.json();
      if (r.ok !== false && j && j.ok !== false && !j.error) return (_screenLast[what] = j);
    } catch (e) {}
    return Object.assign({}, _screenLast[what], { failed: why });
  }
  async function mountScreenRail(force) {
    var pane = $("rail-screen"); if (!pane) return;
    if (typeof window.renderDesktop !== "function") {
      pane.innerHTML = '<div class="railstub">The Screen module is not loaded.</div>';
      return;
    }
    if (_screenBusy) return; _screenBusy = true;
    try {
      var st = await screenRead("shots"), tl = await screenRead("timeline");
      var shots = st.shots || [];
      var full = (_screenPinned && shots.some(function (s) { return s.name === _screenPinned.name; }))
        ? _screenPinned.uri : null;
      var html = window.renderDesktop(st, tl, full);
      if (pane.querySelector("#desk-ctl-card") && pane.querySelector("#desk-live-card")
          && pane.querySelector("#desk-tl-card")) {
        // swap only the two read-only cards: the compose card — what is being
        // typed into it, its focus and its status line — must survive the 4 s poll
        var tmp = document.createElement("div");
        tmp.innerHTML = html;
        var held = document.activeElement;
        held = held && pane.contains(held) ? held.id : "";
        ["desk-live-card", "desk-tl-card"].forEach(function (id) {
          var cur = pane.querySelector("#" + id), next = tmp.querySelector("#" + id);
          if (cur && next && cur.parentNode) cur.parentNode.replaceChild(next, cur);
        });
        // the swap took the focused button with it: its successor has it now
        var succ = held && pane.querySelector("#" + held);
        if (succ && document.activeElement !== succ) succ.focus({ preventScroll: true });
      } else {
        pane.innerHTML = html;
      }
      wireScreen(pane);
      if (window.hermesSandbox) { try { window.hermesSandbox.mount(pane); } catch (e) {} }
    } catch (e) {
      pane.innerHTML = '<div class="railstub">Screen panel unavailable.</div>';
    }
    _screenBusy = false;
    if (!_screenTimer) {
      _screenTimer = setInterval(function () {
        if (!isAgentVisible()) return;
        var rp = $("rail-screen");
        var live = document.querySelector('#agent-rail .railtabs b[data-rail="screen"].live');
        if ((!rp || rp.hidden || !panelShown()) && !live) return;   // poll while shown OR computer_use live
        mountScreenRail(false);
      }, 4000);
    }
  }
  var _capBusy = false;
  function wireScreen(pane) {
    var cap = pane.querySelector("#desk-cap");
    if (cap) cap.onclick = function () {
      if (_capBusy) return;
      _capBusy = true;                  // not `disabled`: that drops the focus
      cap.setAttribute("aria-busy", "true");
      fetch("/api/desktop/capture", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })
        .then(function () { return mountScreenRail(true); })
        .catch(function () {})
        .then(function () {
          _capBusy = false;
          var c = pane.querySelector("#desk-cap"); if (c) c.removeAttribute("aria-busy");
        });
    };
    var ref = pane.querySelector("#desk-refresh");
    if (ref) ref.onclick = function () { mountScreenRail(true); };
    // "Send to agent": idempotent, so re-running it after every re-render is safe
    if (typeof window.deskWireCompose === "function") {
      try { window.deskWireCompose(pane, function () { mountScreenRail(true); }); } catch (e) {}
    }
    var strip = pane.querySelectorAll(".desk-strip img");
    for (var i = 0; i < strip.length; i++) {
      strip[i].onclick = function () {
        var name = this.getAttribute("data-name");
        var big = pane.querySelector("#desk-full");
        if (big && this.getAttribute("src")) { big.src = this.getAttribute("src"); _screenPinned = { name: name, uri: this.getAttribute("src") }; }
        var imgs = pane.querySelectorAll(".desk-strip img");
        for (var k = 0; k < imgs.length; k++) imgs[k].classList.toggle("on", imgs[k].getAttribute("data-name") === name);
      };
    }
  }
  // computer_use lifecycle: red LIVE dot + one auto-switch to Screen per turn.
  // A closed panel stays closed: its button carries the dot (syncPanel).
  var _cuLive = false, _screenAutoSwitched = false;
  function screenLive(on) {
    _cuLive = !!on;
    // the dot is purely CSS-driven off the .live class (b.live .udot),
    // so it survives an openRail() activate and clears when we drop .live.
    var tab = document.querySelector('#agent-rail .railtabs b[data-rail="screen"]');
    if (tab) tab.classList.toggle("live", !!on);
    syncPanel();
    if (on) {
      mountScreenRail(true);
      if (!_screenAutoSwitched) { _screenAutoSwitched = true; openRail("screen"); }
    }
  }

  // ==========================================================================
  // Claude dialogues (full task + response) — /api/claude/recent, display-only
  // ==========================================================================
  var _claudeTimer = null;
  async function loadClaudeRecent() {
    if (!isAgentVisible()) return;
    var d = null;
    try { d = await (await fetch("/api/claude/recent?n=20", { cache: "no-store" })).json(); } catch (e) { return; }
    if (!d || !d.ok) return;
    window.__claudeRecent = d.calls || [];
    var btn = $("ag-deepbtn"), t = $("ag-deepbtn-t");
    var n = window.__claudeRecent.length;
    if (btn) btn.classList.toggle("show", n > 0);
    if (t) t.textContent = "Claude dialogues" + (n ? " · " + n : "");
    if ($("ag-deep") && $("ag-deep").classList.contains("open")) renderDeepList();
  }
  // The list is polled every 12 s while the sheet is open (R2-39): it is only
  // rebuilt when the set of calls changed (keyed by id + ts — entries are
  // immutable once written), and a rebuild keeps the rows the user expanded
  // and the row they were reading where it was on screen.
  function dcKeys(calls) {
    var seen = Object.create(null), out = [];
    for (var i = 0; i < calls.length; i++) {
      var c = calls[i] || {};
      var k = (c.id != null ? String(c.id) : "") + "@" + (c.ts != null ? String(c.ts) : "");
      seen[k] = (seen[k] || 0) + 1;
      out.push(k + "#" + seen[k]);
    }
    return out;
  }
  function dcRowByKey(list, k) {
    var rows = list.querySelectorAll(".dcall");
    for (var i = 0; i < rows.length; i++) if (rows[i].getAttribute("data-k") === k) return rows[i];
    return null;
  }
  function renderDeepList() {
    var list = $("ag-deep-list"); if (!list) return;
    var calls = window.__claudeRecent || [];
    var keys = dcKeys(calls), sig = keys.join("\n");
    if (list.__dcSig === sig) return;                 // nothing new: leave the DOM alone
    if (!calls.length) { list.innerHTML = '<div class="railstub">No deep escalations yet. When the agent asks Claude to reason, the full exchange appears here.</div>'; list.__dcSig = sig; return; }
    // what to keep: expanded rows, the focused row head, and the first row in view + its offset
    var open = Object.create(null), st = list.scrollTop || 0, anchor = null, lt = 0, old = list.querySelectorAll(".dcall"), j;
    for (j = 0; j < old.length; j++) if (old[j].classList.contains("open")) open[old[j].getAttribute("data-k")] = true;
    var fk = null, ae = document.activeElement;
    for (j = 0; j < old.length; j++) if (ae && old[j].contains(ae)) { fk = old[j].getAttribute("data-k"); break; }
    try {
      lt = list.getBoundingClientRect().top;
      for (j = 0; j < old.length; j++) {
        var b = old[j].getBoundingClientRect();
        if (b.height && b.bottom > lt) { anchor = { k: old[j].getAttribute("data-k"), off: b.top - lt }; break; }
      }
    } catch (e) { anchor = null; }
    // the model tag names a thing: "Opus", "Sonnet" (capitalised here, not
    // with text-transform)
    function capWord(w) { w = String(w); return w.charAt(0).toUpperCase() + w.slice(1); }
    var h = "";
    for (var i = 0; i < calls.length; i++) {
      var c = calls[i] || {};
      var bad = c.ok === false || c.error;
      var task = (c.task || "").trim() || "(no task)";
      var resp = bad ? (c.error || c.response || "Claude did not answer.") : (c.response || "(empty response)");
      var secs = c.ms ? (c.ms / 1000).toFixed(c.ms < 10000 ? 1 : 0) + "s" : "";
      var on = open[keys[i]] === true;
      h += '<div class="dcall' + (bad ? " err" : "") + (on ? " open" : "") + '" data-i="' + i + '" data-k="' + esc(keys[i]) + '">'
        + '<button type="button" class="dc-head" aria-expanded="' + (on ? "true" : "false") + '" aria-controls="ag-dc-' + i + '">'
        + '<span class="dc-task">' + esc(task) + '</span>'
        + '<span class="dc-model">' + esc(capWord(c.model || c.depth || "claude")) + '</span>'
        + '<span class="dc-meta">' + esc([callWhen(c.ts), secs].filter(Boolean).join(" · ")) + '</span>'
        + '</button>'
        + '<div class="dc-body" id="ag-dc-' + i + '">'
        + '<div class="dc-k">Asked Claude</div><div class="dc-q">' + esc(task) + '</div>'
        + '<div class="dc-k">' + (bad ? "Result" : "Claude · " + esc(c.depth || "deep")) + '</div><div class="dc-a">' + esc(resp) + '</div>'
        + '</div></div>';
    }
    list.innerHTML = h;
    list.__dcSig = sig;                               // only once the rows are really there
    var rows = list.querySelectorAll(".dcall");
    for (j = 0; j < rows.length; j++) {
      rows[j].querySelector(".dc-head").addEventListener("click", function () {
        var row = this.parentNode;
        row.classList.toggle("open");
        this.setAttribute("aria-expanded", row.classList.contains("open") ? "true" : "false");
      });
    }
    list.scrollTop = st;
    if (anchor) {
      try {
        var nr = dcRowByKey(list, anchor.k);
        if (nr) list.scrollTop = st + (nr.getBoundingClientRect().top - lt - anchor.off);
      } catch (e) {}
    }
    // the rebuild replaced the focused head: hand focus to its replacement
    if (fk) {
      var fr = dcRowByKey(list, fk), fh = fr && fr.querySelector(".dc-head");
      if (fh) { try { fh.focus({ preventScroll: true }); } catch (e) {} }
    }
  }
  var deepOpener = null;
  function deepIsOpen() { var dm = $("ag-deep"); return !!dm && dm.classList.contains("open"); }
  function openDeep() {
    var dm = $("ag-deep"); if (!dm) return;
    var was = dm.classList.contains("open");
    renderDeepList();
    dm.classList.add("open");
    if (!was) {
      var a = document.activeElement;
      deepOpener = (a && a !== document.body && !dm.contains(a)) ? a : null;
      var x = $("ag-deep-x");
      if (x) { try { x.focus({ preventScroll: true }); } catch (e) {} }
    }
    loadClaudeRecent();
    if (!REDUCE) { try { agAnimate(dm.querySelector(".dsheet"), { opacity: [0, 1], transform: ["translateY(10px)", "none"] }, { duration: 0.4, easing: SPRING }); } catch (e) {} }
  }
  function closeDeep() {
    var dm = $("ag-deep"); if (!dm) return;
    var was = dm.classList.contains("open");
    dm.classList.remove("open");
    if (!was) return;
    // focus goes back where it came from (the Claude dialogues button)
    var back = (deepOpener && deepOpener.isConnected) ? deepOpener : $("ag-deepbtn");
    deepOpener = null;
    var a = document.activeElement;
    if (back && (!a || a === document.body || dm.contains(a))) { try { back.focus({ preventScroll: true }); } catch (e) {} }
  }
  function deepFocusables(root) {
    var all = root.querySelectorAll("button,input,select,textarea,a[href],[tabindex]"), out = [];
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (el.tabIndex >= 0 && !el.disabled && !(el.closest && el.closest("[hidden]"))) out.push(el);
    }
    return out;
  }
  function onDeepKey(e) {
    if (e.defaultPrevented) return;
    if (!deepIsOpen()) {                 // the rail overlay, same rule
      if ((e.key === "Escape" || e.key === "Esc") && railPanelOpen()) { e.preventDefault(); closeRailPanel(true); }
      return;
    }
    var dm = $("ag-deep"), sheet = dm.querySelector(".dsheet") || dm;
    if (e.key === "Escape" || e.key === "Esc") {
      e.preventDefault();
      closeDeep();
      return;
    }
    if (e.key === "Tab") {               // keep Tab inside the open sheet
      var f = deepFocusables(sheet);
      if (!f.length) { e.preventDefault(); return; }
      var i = f.indexOf(document.activeElement);
      if (i < 0 || (e.shiftKey && i === 0) || (!e.shiftKey && i === f.length - 1)) {
        e.preventDefault();
        f[e.shiftKey ? (i <= 0 ? f.length - 1 : 0) : 0].focus();
      }
    }
  }

  // ==========================================================================
  // On-demand "Escalate to Claude" on a normal bot reply (display/answer-only)
  // ==========================================================================
  // ---- "Escalate to Claude" master switch (index.html owns the state) ------
  // When escalation is off the manual button must not be offered — pressing it
  // would send the question to Claude anyway, which is exactly what the switch
  // says will not happen. `null`/absent (older backend, no route) means "no
  // switch exists", and we behave exactly as before.
  var escEnabled = true;
  function escSyncButtons() {
    var msgs = $("msgs"); if (!msgs) return;
    var rows = msgs.querySelectorAll(".esc-row");
    for (var i = 0; i < rows.length; i++) rows[i].hidden = !escEnabled;
  }
  function escReadState() {
    try {
      if (typeof window.claudeEscalationState === "function") escEnabled = window.claudeEscalationState() !== false;
    } catch (e) {}
  }
  try {
    escReadState();
    window.addEventListener("hermes:claude-escalation", function (ev) {
      var det = (ev && ev.detail) || {};
      escEnabled = !(det.available !== false && det.enabled === false);
      escSyncButtons();                       // hides immediately / re-shows
    });
  } catch (e) {}

  function decorateEscalate() {
    var msgs = $("msgs"); if (!msgs) return;
    var bots = msgs.querySelectorAll(".bubble.bot");
    var target = null;
    for (var i = bots.length - 1; i >= 0; i--) {
      var b = bots[i];
      if (b.classList.contains("err")) continue;
      if (b.getAttribute("data-esc") === "1") { target = null; break; }   // newest already decorated
      target = b; break;
    }
    if (!target) return;
    if (target.querySelector(".turn-now")) return;           // its turn still runs
    target.setAttribute("data-esc", "1");
    if (target.querySelector(".deepcard")) return;          // auto-route already answered
    // find the user question that produced this reply (FULL text — the first
    // line alone lost multi-line questions)
    var q = "";
    var prev = target;
    while (prev) {
      prev = prev.previousSibling;
      if (prev && prev.classList && prev.classList.contains("user")) { q = (prev.textContent || "").trim().slice(0, 4000); break; }
    }
    var row = document.createElement("div");
    row.className = "esc-row";
    row.hidden = !escEnabled;      // built either way so the event can un-hide
    var btn = document.createElement("button");
    btn.className = "esc-btn";
    btn.innerHTML = svg("bridge") + "Escalate to Claude";
    btn.title = "Re-run this question through Claude for deeper reasoning";
    btn.addEventListener("click", function () { doEscalate(btn, target, q); });
    row.appendChild(btn);
    var keep = stick();
    target.appendChild(row); keep();
  }
  // ---- Claude auto-route (aux_autoroute) — render deep {state,...} on a bubble
  function deepIcon() { return svg("bridge"); }
  // the card comes with the answer: until then the conversation's live line says
  // that Claude has the question (index.html claudeLine)
  function ensureDeepCard(bubble) {
    var card = bubble.querySelector(".deepcard");
    if (card) return card;
    card = document.createElement("div");
    card.className = "deepcard";
    card.innerHTML = '<div class="dk-head">' + deepIcon() + '<span class="dk-lab">Claude</span>'
      + '<span class="dk-meta"></span></div><div class="dk-body md"></div>';
    bubble.appendChild(card);
    return card;
  }
  function askingLine(bubble, on, since) {
    return typeof window.claudeLine === "function" ? window.claudeLine(bubble, on, since) : null;
  }
  function fillDeepCard(card, d) {
    var meta = card.querySelector(".dk-meta"), body = card.querySelector(".dk-body"), lab = card.querySelector(".dk-lab");
    if (d.reason) card.title = d.reason;
    if (d.ok && d.text) {
      var secs = d.ms ? (d.ms / 1000).toFixed(d.ms < 10000 ? 1 : 0) + "s" : "";
      lab.textContent = "Claude · " + (d.depth === "deep" ? "deep" : "quick") + (d.auto ? " · auto" : "");
      meta.textContent = [d.model || "", secs, t12(d.ts || Date.now() / 1000)].filter(Boolean).join(" · ");
      body.innerHTML = (typeof window.renderMd === "function") ? window.renderMd(d.text) : esc(d.text);
      card.classList.remove("err");
    } else {
      card.classList.add("err");
      lab.textContent = d.refused ? "Claude declined" : "Claude unavailable";
      meta.textContent = t12(Date.now() / 1000);
      body.textContent = d.error || "Claude could not answer this.";
    }
  }
  var _deepDone = {};                                  // jid -> rendered final state
  var _deepAt = {}, _deepLine = {};                    // jid -> when Claude was asked · its live line
  // The router's Claude job, forwarded on every poll of its turn and after it:
  // state "thinking" while Claude has the question, anything else (null too)
  // when it does not. Words only: the badge, and the state line at rest.
  // `elapsed`: seconds the turn runs, which is as long as Claude has had it.
  window.hermesDeepState = function (jid, state, elapsed) {
    var on = state === "thinking", had = _deepJobs[jid] != null;
    if (on && _deepAt[jid] == null) _deepAt[jid] = performance.now() - (elapsed || 0) * 1000;
    if (!on) deepLineEnd(jid);
    if (on || state === "done") _autoAt = Date.now();
    if (on === had) return;
    if (on) _deepJobs[jid] = "sent to Claude automatically"; else delete _deepJobs[jid];
    if (!_busy) drawRest();
    syncBrainText();
  };
  function deepLineEnd(jid) {
    var l = _deepLine[jid]; delete _deepLine[jid];
    if (l) { var keep = stick(); l.end(); keep(); }
  }
  // index.html's chatStick(): a reader at the end stays at it, a card that waits where it is
  function stick() { return typeof chatStick === "function" ? chatStick() : function () {}; }
  window.hermesDeep = function (jid, bubble, d) {
    if (d) window.hermesDeepState(jid, d.state);
    if (!bubble || !d) return;
    if (d.state === "suggest") {                       // just flag the escalate button
      bubble.setAttribute("data-deep-suggest", d.reason || "");
      var b = bubble.querySelector(".esc-btn");
      if (b) { b.classList.add("suggest"); b.title = "Looks like a hard question — " + (d.reason || ""); }
      return;
    }
    var keep = stick();
    bubble.setAttribute("data-esc", "1");
    var row = bubble.querySelector(".esc-row"); if (row) row.remove();
    if (d.state === "thinking") {
      if (!_deepLine[jid] && bubble.isConnected) {
        _deepLine[jid] = askingLine(bubble, "It has your question too", _deepAt[jid] || performance.now());
      }
      keep();
      return;
    }
    var card = ensureDeepCard(bubble);
    if (_deepDone[jid]) return;
    _deepDone[jid] = true;
    fillDeepCard(card, d);
    if (d.ok) { try { loadClaudeRecent(); } catch (e) {} }
    else if (!d.refused) {                             // unavailable → offer manual retry
      bubble.removeAttribute("data-esc"); try { decorateEscalate(); } catch (e) {}
    }
    keep();
  };

  var _askSeq = 0;
  async function doEscalate(btn, bubble, question) {
    if (!question) { question = (bubble.textContent || "").slice(0, 400); }
    btn.disabled = true;
    var keep = stick(), line = askingLine(bubble, "", performance.now());
    btn.parentNode.hidden = true;                      // the line says it
    keep();
    var ask = "ask:" + (++_askSeq);
    _deepJobs[ask] = "deep reasoning — on demand";
    if (!_busy) drawRest();
    syncBrainText();
    var task = question + "\n\n(Please reason more deeply and thoroughly than a quick answer — lay out the considerations and give your best-reasoned response.)";
    var d = null;
    try {
      d = await (await fetch("/api/claude/think", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ task: task, depth: "deep" })
      })).json();
    } catch (e) { d = { ok: false, error: "Could not reach Claude." }; }
    keep = stick();
    if (line) line.end();
    btn.parentNode.hidden = !escEnabled;
    var card = ensureDeepCard(bubble);
    card.classList.remove("err");
    card.querySelector(".dk-lab").textContent = "Claude · deep";
    var meta = card.querySelector(".dk-meta");
    var body = card.querySelector(".dk-body");
    delete _deepJobs[ask];
    if (!_busy) drawRest();
    syncBrainText();
    if (d && d.ok && (d.text || d.response)) {
      var secs = d.ms ? (d.ms / 1000).toFixed(d.ms < 10000 ? 1 : 0) + "s" : "";
      if (meta) meta.textContent = [esc(d.model || "opus"), secs, t12(Date.now() / 1000)].filter(Boolean).join(" · ");
      var ans = d.text || d.response;
      body.innerHTML = (typeof window.renderMd === "function") ? window.renderMd(ans) : esc(ans);
      btn.innerHTML = svg("check") + "Answered by Claude";
      loadClaudeRecent();
    } else {
      card.classList.add("err");
      card.querySelector(".dk-lab").textContent = (d && d.refused) ? "Claude declined" : "Claude unavailable";
      if (meta) meta.textContent = t12(Date.now() / 1000);
      body.textContent = (d && (d.text || d.reason || d.error)) || "Claude could not answer this.";
      btn.disabled = false;
      btn.innerHTML = svg("bridge") + "Escalate to Claude";
    }
    keep();
  }

  // ==========================================================================
  // polling lifecycle (visibility + view gated)
  // ==========================================================================
  function isAgentVisible() {
    var va = $("view-agent");
    return !!(va && !va.hidden
      && (typeof document.visibilityState === "undefined"
        || document.visibilityState === "visible"));
  }
  function startAgentPolls() {
    if (!_brainTimer) { pollBrain(); _brainTimer = setInterval(function () { if (isAgentVisible()) pollBrain(); }, 5000); }
    if (!_pulseTimer) { loadPulse(); _pulseTimer = setInterval(loadPulse, 10000); }
    if (!_tickTimer) { _tickTimer = setInterval(crossfade, 8000); }
    if (!_claudeTimer) { loadClaudeRecent(); _claudeTimer = setInterval(function () { if (isAgentVisible()) loadClaudeRecent(); }, 12000); }
    // keep the Local AI section live in the sidebar
    if (!window.__agentAiTimer) window.__agentAiTimer = setInterval(function () {
      if (isAgentVisible() && typeof window.renderAIInfo === "function") window.renderAIInfo();
      if (isAgentVisible()) { try { refreshIdle(); } catch (e) {} }
    }, 5000);
  }
  function stopAgentPolls() {
    if (_brainTimer) { clearInterval(_brainTimer); _brainTimer = null; }
    if (_pulseTimer) { clearInterval(_pulseTimer); _pulseTimer = null; }
    if (_tickTimer) { clearInterval(_tickTimer); _tickTimer = null; }
    if (_claudeTimer) { clearInterval(_claudeTimer); _claudeTimer = null; }
    if (_recTimer) { clearInterval(_recTimer); _recTimer = null; }
    if (_screenTimer) { clearInterval(_screenTimer); _screenTimer = null; }
  }

  // ==========================================================================
  // boot
  // ==========================================================================
  function migrateStoredView() {
    var sv = null;
    try { sv = localStorage.getItem("hermes_view"); } catch (e) {}
    if (sv === "console" || sv === "desktop" || sv === "agent") {
      try { localStorage.setItem("hermes_view", "agent"); } catch (e) {}
      return "agent";
    }
    return sv;
  }

  function boot() {
    buildShell();
    try { upgradeSideSections(); } catch (e) {}
    addTab();
    wrapSetView();
    wrapAgentState();
    try { watchAiRows(); refreshIdle(); } catch (e) {}
    var target = migrateStoredView();
    if (target === "agent" && typeof window.setView === "function") window.setView("agent");
    document.addEventListener("visibilitychange", function () {
      if (isAgentVisible()) { pollBrain(); loadPulse(); }
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  // exports for the headless render harness (expand.js pattern)
  window.__agentTest = {
    buildShell: buildShell, brainBadgeHtml: brainBadgeHtml,
    driveHero: driveHero, setSigil: setSigil, syncTurns: syncTurns,
    loadPulse: loadPulse, crossfade: crossfade,
    enterAgent: enterAgent, exitAgent: exitAgent, pollBrain: pollBrain,
    mountRecordRail: mountRecordRail, mountScreenRail: mountScreenRail,
    openRail: openRail, screenLive: screenLive,
    loadClaudeRecent: loadClaudeRecent, renderDeepList: renderDeepList,
    openDeep: openDeep, closeDeep: closeDeep,
    decorateEscalate: decorateEscalate, doEscalate: doEscalate, t12: t12,
    upgradeSideSections: upgradeSideSections, sideState: sideState,
    modelState: modelState, idleLabel: idleLabel, idleDetail: idleDetail,
    setFacts: function (a) { _tickFacts = Array.isArray(a) ? a.slice() : []; },
    stateFact: stateFact, refreshIdle: refreshIdle, aiStateNote: aiStateNote,
    syncBrainText: syncBrainText, showPanel: showPanel, panelShown: panelShown,
    openRailPanel: openRailPanel, closeRailPanel: closeRailPanel,
    railNarrow: railNarrow, RAIL_DOCK: RAIL_DOCK
  };
})();
