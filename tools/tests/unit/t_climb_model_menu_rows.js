// Model menu rows (design climb 2026-11-12): one title line (name, badges,
// and the action or state word on that same line), one spec line whose full
// text is also in Details, warnings kept on the row, an action that looks
// like a button and a state that does not, and the model in use (running or
// asleep) being the row keyboard focus lands on when the menu opens.
//
// Runs the REAL index.html in the mini DOM (_a11y_dom.js); no dashboard.
"use strict";
const { bootDashboard, DEFAULT_MODELS, harness } = require("./_a11y_dom.js");
const T = harness();

function fixture() {
  const f = JSON.parse(JSON.stringify(DEFAULT_MODELS));
  f.idle_suspended = true;                    // the model in use is asleep
  f.models = [
    { id: "a/First-9B", label: "First 9B", downloaded: true, ram: 7, fit: "ok", download_gb: 6, note: "background lane · fast" },
    { id: "a/Unc-27B", label: "Unc 27B", active: true, downloaded: true, ram: 19, fit: "ok", download_gb: 17,
      uncensored: true, verified: false, note: "no refusals · abliterated 27B · MTP ~2x" },
    { id: "a/Tight-35B", label: "Tight 35B", downloaded: false, ram: 46, fit: "tight", download_gb: 20, note: "MoE" },
    { id: "a/Huge-70B", label: "Huge 70B", downloaded: false, ram: 60, fit: "no", download_gb: 40 },
    // round 3: a verified:false row with a passing drill record shows ONE state
    { id: "a/Drilled-27B", label: "Drilled 27B", downloaded: true, ram: 19, fit: "ok", download_gb: 17,
      uncensored: true, verified: false, drilled: true, drill_pass: true, drill_score: 6, drill_of: 6,
      license_note: "Apache-2.0", note: "no refusals · abliterated 27B · 4-bit subfolder · unverified until drilled" },
    { id: "a/Failed-9B", label: "Failed 9B", downloaded: true, ram: 7, fit: "ok", download_gb: 6,
      verified: true, drilled: true, drill_pass: false, drill_score: 2, drill_of: 6, license_note: "Apache-2.0", note: "fast" }
  ];
  f.drill_running = null;
  return f;
}

(async function main() {
  console.log("model menu rows");
  const w = await bootDashboard({ routes: { "/api/models": fixture() }, aux: ["aux_promotion.js"] });
  const d = w.document, menu = d.getElementById("model-menu"), pill = d.getElementById("model-pill");
  await w.__run("loadModels()"); await w.__tick();
  const row = (id) => menu.querySelector('.mmi[data-id="' + id + '"]');
  const first = row("a/First-9B"), unc = row("a/Unc-27B"), tight = row("a/Tight-35B"), huge = row("a/Huge-70B");

  T.check("the action word sits on the title line, beside the name",
    [first, unc, tight, huge].every((r) => r && r.querySelector(".mmt .act") && r.querySelector(".mmt .nm")));
  T.check("badges sit on the title line too", unc.querySelector(".mmt .mmtags .mmunc") && /unverified until drilled/.test(unc.querySelector(".mmtags").textContent));
  T.check("an action is a button-like chip", !first.querySelector(".act").classList.contains("st") && first.querySelector(".act").textContent === "switch");
  T.check("a state word is plain text ('asleep', 'won't fit')",
    unc.querySelector(".act").classList.contains("st") && unc.querySelector(".act").textContent === "asleep" &&
    huge.querySelector(".act").classList.contains("st"));
  T.check("the asleep model in use is the current row", unc.getAttribute("aria-current") === "true" && !first.hasAttribute("aria-current"));
  T.check("the uncensored warning stays on the row, said once",
    unc.querySelector(".mmunc-l").textContent === "no refusals — the approval gate is the only brake" &&
    !/no refusals/.test(unc.querySelector(".rm2").textContent));
  T.check("one spec line per row, its full text in Details",
    [first, unc, tight].every((r) => r.querySelectorAll(".rm2").length === 1) &&
    /no refusals · abliterated 27B/.test(d.getElementById("mmdd-a_Unc-27B").textContent));
  T.check("a fit 'ok' line moved off the row (Details has RAM needed)",
    !first.querySelector(".mmfit") && /~7 GB of 64 GB/.test(d.getElementById("mmdd-a_First-9B").textContent));
  T.check("tight and no keep their reason on the row",
    /tight/.test((tight.querySelector(".mmfit.warn") || {}).textContent || "") && /too big/.test((huge.querySelector(".mmfit.bad") || {}).textContent || ""));
  T.check("the Details panel is still a sibling after the row", unc.nextElementSibling && unc.nextElementSibling.id === "mmdd-a_Unc-27B");

  // ---- round 3: one verification state, drill + licence in Details ----------
  await w.__run("loadModels()"); await w.__tick(); await w.__tick();
  const drilled = row("a/Drilled-27B"), failed = row("a/Failed-9B"), unc2 = row("a/Unc-27B"), first2 = row("a/First-9B");
  const states = (r) => [...r.querySelectorAll(".mmunv")].map((x) => x.textContent);
  T.check("a passing drill record is the row's one state (no 'unverified', no '— undrilled')",
    JSON.stringify(states(drilled)) === JSON.stringify(["✓ drilled 6/6"]) && !/undrilled|unverified/.test(drilled.textContent), states(drilled));
  T.check("a failed record is the one state", JSON.stringify(states(failed)) === JSON.stringify(["✗ failed 2/6"]), states(failed));
  T.check("an undrilled verified:false row says 'unverified until drilled' once",
    JSON.stringify(states(unc2)) === JSON.stringify(["unverified until drilled"]) && !/undrilled/.test(unc2.textContent.replace("unverified until drilled", "")));
  T.check("a verified, undrilled row shows no state chip", states(first2).length === 0);
  T.check("no drill line or Drill button left on any row", !menu.querySelector(".mmi .pro-line, .mmi .pro-drill, .mmi .pro-lic"));
  const ddD = d.getElementById("mmdd-a_Drilled-27B"), ddU = d.getElementById("mmdd-a_Unc-27B");
  T.check("Details holds the drill record, the Re-drill button and the licence",
    /✓ drilled 6\/6/.test(ddD.textContent) && ddD.querySelector(".pro-drill") && ddD.querySelector(".pro-drill").textContent === "Re-drill" &&
    /License/.test(ddD.textContent) && /Apache-2.0/.test(ddD.textContent));
  T.check("an undrilled downloaded row's Details offers Drill", ddU.querySelector(".pro-drill") && ddU.querySelector(".pro-drill").textContent === "Drill" && /— undrilled/.test(ddU.textContent));
  let drillPosts = 0;
  w.confirm = () => true;
  const origFetch = w.fetch;
  w.fetch = (u, o) => { if (u === "/api/models/drill" && o && o.method === "POST") { drillPosts++; return Promise.resolve({ json: () => Promise.resolve({ ok: false, error: "test" }) }); } return origFetch(u, o); };
  w.alert = () => {};
  let rowClicked = false; const oc = drilled.onclick; drilled.onclick = () => { rowClicked = true; };
  ddD.querySelector(".pro-drill").click(); await w.__tick();
  drilled.onclick = oc; w.fetch = origFetch;
  T.check("the Details Drill button still starts a drill (POST) and never fires the row's switch", drillPosts === 1 && !rowClicked);
  // an open Details panel survives the 30 s rebuild, Drill row included
  d.querySelector('.mmdt[data-det="a/Drilled-27B"]').click();
  await w.__run("loadModels()"); await w.__tick(); await w.__tick();
  const ddD2 = d.getElementById("mmdd-a_Drilled-27B");
  T.check("an open Details panel stays open, with its Drill row, after a rebuild",
    !ddD2.hidden && ddD2.querySelector(".pro-drill") && ddD2.querySelectorAll(".pro-drill").length === 1);
  const spec = drilled.querySelector(".rm2");
  T.check("the spec line is whole facts (no ellipsis), the RAM figure last and whole",
    [...spec.querySelectorAll(".sf")].map((x) => x.textContent.replace(/\u00a0·$/, "")).join("|") === "abliterated 27B|4-bit subfolder|~19\u00a0GB RAM");
  const tr = drilled.querySelector(".mmt > .mmtags.row");
  T.check("an uncensored row's two marks share ONE line under the name (a full-width grid row, badge then state)",
    tr && tr.parentNode === drilled.querySelector(".mmt") && !drilled.querySelector(".mmn .mmtags") &&
    [...tr.children].map((x) => x.className).join("|") === "mmunc|mmunv pass" &&
    /grid-column:1\/-1/.test(require("fs").readFileSync(require("path").resolve(__dirname, "../../../dashboard/index.html"), "utf8").match(/\.mmi \.mmtags\.row\{[^}]*\}/)[0]));
  T.check("a row with only a state chip keeps it beside the name", failed.querySelector(".mmn .mmtags .mmunv") && !failed.querySelector(".mmtags.row"));
  T.check("the name and the action stay on the title line's two cells",
    [drilled, unc2].every((r) => { const k = [...r.querySelector(".mmt").children]; return k[0].classList.contains("mmn") && k[1].classList.contains("act"); }));
  T.check("the uncensored sentence stays on the row", drilled.querySelector(".mmunc-l") && drilled.querySelector(".mmunc").textContent === "Uncensored");

  menu.hidden = true;
  pill.focus(); pill.click(); await w.__tick();
  T.check("opened from the keyboard, focus lands on the model in use", d.activeElement === row("a/Unc-27B"),
    d.activeElement && (d.activeElement.dataset.id || d.activeElement.id));

  // ---- unslop 2026-12-21: the roster in three groups (mmGroup / MM_HEADS) ----
  // A roster in mixed order: the menu draws In use, On this Mac (complete on
  // disk only), Available to download — a model still DOWNLOADING is not on
  // this Mac yet — keeping the roster's own order inside each group.
  const mixed = JSON.parse(JSON.stringify(DEFAULT_MODELS));
  mixed.models = [
    { id: "g/Local-A", label: "Local A", downloaded: true, ram: 7, fit: "ok", download_gb: 6 },
    { id: "g/Remote-A", label: "Remote A", downloaded: false, ram: 7, fit: "ok", download_gb: 6 },
    { id: "g/Active", label: "Active", active: true, downloaded: true, ram: 19, fit: "ok", download_gb: 17 },
    { id: "g/Pulling", label: "Pulling", downloaded: false, downloading: true, ram: 7, fit: "ok", download_gb: 6, remaining_gb: 3 },
    { id: "g/Local-B", label: "Local B", downloaded: true, ram: 7, fit: "ok", download_gb: 6 },
    { id: "g/Remote-B", label: "Remote B", downloaded: false, ram: 7, fit: "ok", download_gb: 6 }
  ];
  menu.hidden = true;
  w.__routes["/api/models"] = mixed;
  await w.__run("loadModels()"); await w.__tick(); await w.__tick();
  const seq = [...menu.children].filter((x) => x.classList && (x.classList.contains("mmhead") || x.classList.contains("mmi")))
    .map((x) => x.classList.contains("mmhead") ? "H:" + x.textContent : x.dataset.id);
  const wantSeq = ["H:In use", "g/Active", "H:On this Mac", "g/Local-A", "g/Local-B",
    "H:Available to download", "g/Remote-A", "g/Pulling", "g/Remote-B"];
  T.check("groups: In use, On this Mac, Available to download — roster order kept inside each",
    JSON.stringify(seq) === JSON.stringify(wantSeq), seq);
  T.check("a model still downloading sits under 'Available to download', not 'On this Mac'",
    seq.indexOf("g/Pulling") > seq.indexOf("H:Available to download") &&
    (row("g/Pulling").querySelector(".act") || {}).textContent === "downloading…");
  T.check("each group label is a quiet header, never a menu item",
    [...menu.querySelectorAll(".mmhead")].every((h) => h.getAttribute("role") === "none" && !(h.tabIndex >= 0)));
  menu.hidden = false;
  // homogeneity pass 2026-12-21: the agent's state block sits right under the
  // In use row, so ArrowDown from it lands on the block's first row, and the
  // header-skipping property is checked across On this Mac → Available
  row("g/Active").focus();
  w.__key(row("g/Active"), "ArrowDown");
  T.check("ArrowDown from the In use row moves into the state block under it (Wake / Pause first)",
    d.activeElement && /^mm-(power|wake)$/.test(d.activeElement.id), d.activeElement && (d.activeElement.dataset.id || d.activeElement.id));
  row("g/Local-B").focus();
  w.__key(row("g/Local-B"), "ArrowDown");
  T.check("ArrowDown from the last row of a group skips the next header to the first row under it",
    d.activeElement === row("g/Remote-A"), d.activeElement && (d.activeElement.dataset.id || d.activeElement.className));

  // the whole menu, in order: In use, the state block (Wake/Pause, Thinking,
  // memory, Claude escalation, Background), On this Mac, Available to
  // download with Browse Hugging Face… LAST in it; the scroll cue stays last
  w.hermesHF = { open: function () {} };
  menu.hidden = true;
  await w.__run("loadModels()"); await w.__tick(); await w.__tick();
  const tok = (x) => x.classList.contains("mmhead") ? "H:" + x.textContent : x.classList.contains("mmi") ? x.dataset.id :
    x.classList.contains("mmmem") ? "mem" : x.classList.contains("scue") ? "scue" :
    x.classList.contains("mmdd") ? null : x.id ? "#" + x.id : null;   // a row's Details panel rides with its row
  const full = [...menu.children].map(tok).filter(Boolean);
  const wantFull = ["H:In use", "g/Active", "#mm-power", "#mm-think", "mem", "#mm-esc", "#mm-bg",
    "H:On this Mac", "g/Local-A", "g/Local-B",
    "H:Available to download", "g/Remote-A", "g/Pulling", "g/Remote-B", "#mm-hf"];
  T.check("menu order: In use · state block · On this Mac · Available to download (Browse Hugging Face… last)",
    JSON.stringify(full.filter((x) => x !== "scue")) === JSON.stringify(wantFull), full);
  T.check("the scroll cue stays the menu's last child", !!menu.lastElementChild && menu.lastElementChild.classList.contains("scue"),
    menu.lastElementChild && menu.lastElementChild.className);
  // a model that cannot answer without thinking (Muse): the switch is between
  // short and longer thinking, never "off"
  for (const [on, name] of [[false, "Thinking: short"], [true, "Thinking: longer"]]) {
    const always = JSON.parse(JSON.stringify(mixed));
    always.thinking = { supported: true, enabled: on, always: true };
    w.__routes["/api/models"] = always;
    await w.__run("loadModels()"); await w.__tick(); await w.__tick();
    const th = d.getElementById("mm-think");
    T.check(`a model that always thinks reads "${name}"`, th && th.querySelector(".nm").textContent === name
      && !/direct answers|turn off/.test(th.textContent), th && th.textContent);
  }
  // every roster model already on this Mac: Browse Hugging Face… still sits
  // under an "Available to download" label of its own
  const allLocal = JSON.parse(JSON.stringify(mixed));
  allLocal.models = allLocal.models.filter((m) => m.downloaded);
  w.__routes["/api/models"] = allLocal;
  await w.__run("loadModels()"); await w.__tick(); await w.__tick();
  const tail = [...menu.children].map(tok).filter((x) => x && x !== "scue").slice(-2);
  T.check("with nothing left to download, Browse Hugging Face… keeps its own 'Available to download' label",
    JSON.stringify(tail) === JSON.stringify(["H:Available to download", "#mm-hf"]), tail);
  delete w.hermesHF;

  // paused: the model in use keeps aria-current, draws the --warn ring
  // (.paused, never .on) and says "paused"; the pill says "Paused"
  const pausedFx = JSON.parse(JSON.stringify(mixed)); pausedFx.paused = true;
  w.__routes["/api/models"] = pausedFx;
  await w.__run("loadModels()"); await w.__tick(); await w.__tick();
  const pa = row("g/Active");
  T.check("paused: the row in use has class 'paused', no 'on', and stays the current row",
    pa.classList.contains("paused") && !pa.classList.contains("on") && pa.getAttribute("aria-current") === "true", pa.className);
  T.check("paused: its state word is the plain-text 'paused'",
    pa.querySelector(".act").classList.contains("st") && pa.querySelector(".act").textContent === "paused");
  T.check("paused: the header pill says 'Paused' on a 'pdot paused' bead",
    d.getElementById("p-model-t").textContent === "Paused" && d.getElementById("p-model").className === "pdot paused",
    [d.getElementById("p-model-t").textContent, d.getElementById("p-model").className]);

  T.done();
})().catch((e) => { console.log("FAIL threw " + (e && e.stack || e)); console.log("TESTS 0 passed 1 failed"); process.exit(1); });
