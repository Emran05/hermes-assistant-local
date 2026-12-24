#!/usr/bin/env python3
"""The background lane's Start and Stop, and Muse as its model (2026-12-23).

aux_bglane.py is the owner's switch for com.hermes.mlx-bg. Loads the REAL
server.py with every aux module against a throwaway HOME. launchctl, the port
probe and the process check are stubs: nothing is started, nothing is loaded.

  1  Muse is for background jobs: in the roster, for the advisor, in words;
     never a plan's assistant, not even drilled, and never made active
  2  what it needs beside each assistant on a 64 GB Mac, under the ceiling
  3  Start: only on the POST, the token and launchctl calls it makes, and when
     it refuses (not here, does not fit, no room now, launchctl fails)
  4  the states: starting, running, failed; Stop
  5  nothing else starts it: pause, resume, wake, choosing the model
  6  background work uses the lane while the assistant is asleep
  7  mlx-server-bg.sh: the gate, and how it starts Muse
"""
import importlib.util
import json
import os
import subprocess as real_sub
import sys
import tempfile
import types

FAILS, PASSES = [], [0]


def check(name, cond, extra=""):
    if cond:
        PASSES[0] += 1
        print("  ok   %s" % name)
    else:
        FAILS.append(name)
        print("  FAIL %s %s" % (name, extra))


TMP = tempfile.mkdtemp(prefix="hermes-bg-lane-")
os.environ["HOME"] = TMP
DATA = os.path.join(TMP, ".hermes", "dashboard")
os.makedirs(DATA)
_HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get("HERMES_REPO") or os.path.dirname(os.path.dirname(os.path.dirname(_HERE)))
DASH = os.path.join(REPO, "dashboard")
sys.path.insert(0, DASH)
spec = importlib.util.spec_from_file_location("hermes_server_bg_lane", os.path.join(DASH, "server.py"))
srv = importlib.util.module_from_spec(spec)
sys.modules["hermes_server_bg_lane"] = srv
spec.loader.exec_module(srv)
assert srv.HOME == TMP, srv.HOME

M27, M9 = "mlx-community/Qwen3.8-27B-4bit", "mlx-community/Qwen3.5-9B-4bit"
MUSE = "lmstudio-community/Muse-Glimmer-1.5-30B-MLX-4bit"
TOKEN, STOPPED = os.path.join(DATA, "model-start-ok-bg"), os.path.join(DATA, "bg-lane-stopped")
BG_MODEL, ACTIVE = os.path.join(DATA, "bg-model"), os.path.join(DATA, "active-model")


class Mac:
    """This Mac's launchd, the lane's port and its process, as stubs."""
    def __init__(self):
        self.calls, self.loaded, self.up, self.alive, self.fail = [], False, False, False, ""

    def run(self, argv, **kw):
        argv = [str(a) for a in argv]
        self.calls.append(argv)
        rc = 0
        if argv[0] == "launchctl":
            op = argv[1]
            if op == "print":
                rc = 0 if self.loaded else 113
            elif op == self.fail:
                rc = 5
            elif op == "bootstrap":
                self.loaded = True
            elif op == "kickstart":
                self.alive = True
            elif op == "bootout":
                rc, self.loaded = (0 if self.loaded else 3), False
                self.alive = self.up = False
        else:
            rc = 1
        return types.SimpleNamespace(returncode=rc, stdout="", stderr="Input/output error" if rc else "")

    def ops(self):
        return [a[1] for a in self.calls if a[0] == "launchctl" and a[1] != "print"]


mac = Mac()
srv.subprocess = types.SimpleNamespace(run=mac.run, SubprocessError=real_sub.SubprocessError,
                                       TimeoutExpired=real_sub.TimeoutExpired, PIPE=-1, DEVNULL=-3, STDOUT=-2,
                                       Popen=lambda *a, **k: (_ for _ in ()).throw(AssertionError("no Popen here")))
srv._bg_probe = lambda: mac.up
srv._onb_bg_proc_alive = lambda: mac.alive
srv._onb_bg_health_model = lambda: None
srv.time = types.SimpleNamespace(**{k: getattr(srv.time, k) for k in dir(srv.time) if not k.startswith("__")})
srv.time.sleep = lambda s: None
HW = srv._adv_machine("Apple M5 Max", 64, 40, "MacBook Pro", True, metal_bytes=55662788608)
srv._adv_hw = lambda *a, **k: HW
srv._machine_ram_gb = lambda: 64
srv.MLX_SOFT_GB, srv.MLX_HARD_GB = srv._mem_ceilings(64, {})
srv.model_online = lambda *a, **k: ONLINE[0]
ONLINE, HELD, HERE_ = [False], [0.0], {M27, M9, MUSE}
srv.mlx_admission = lambda: (HELD[0] < srv.MLX_SOFT_GB, HELD[0], srv.MLX_SOFT_GB)
srv._model_downloaded = lambda mid, *a: mid in HERE_
srv._draft_ready = lambda e: True
os.makedirs(os.path.dirname(srv.BGL_PLIST))
open(srv.BGL_PLIST, "w").close()


def put(path, text):
    with open(path, "w") as f:
        f.write(text)


def call(route, body=None):
    fn = (srv.POST_ROUTES if body is not None else srv.GET_ROUTES)[route]
    r = fn(srv.RouteCtx({}, body or {}, route))
    return (r[0], r[1]) if isinstance(r, tuple) else (r, 200)


def fresh():
    mac.__init__()
    for p in (TOKEN, STOPPED, os.path.join(DATA, "bg-model.pending")):
        if os.path.exists(p):
            os.remove(p)
    srv._bgl_asked["at"] = 0.0
    srv._widget_cache.clear()
    HELD[0] = 0.0


print("\n1. Muse is for background jobs")
seed = next(m for m in srv._SEED_MODELS if m["id"] == MUSE)
check("the roster row says so", seed["role"] == "background" and seed["lane_only"] is True
      and "background jobs" in seed["note"], seed)
check("the roster and the advisor agree on which models are only for that",
      {m["id"] for m in srv._SEED_MODELS if m.get("lane_only")}
      == {k for k, f in srv._ADV_FACTS.items() if f.get("role") == "lane"} == {MUSE})
put(ACTIVE, M27 + "\n")
srv._model_registry()
with open(os.path.join(DATA, "models.json")) as f:
    stored = next(m for m in json.load(f)["models"] if m["id"] == MUSE)
check("that fact is the seed's: models.json never holds it", "lane_only" not in stored, stored)
rows = {m["id"]: m for m in srv.models_payload()["models"]}
check("the model list carries it, on this one only", [i for i, m in rows.items() if m.get("lane_only")] == [MUSE])
check("the advisor's word for it: not suggested as the assistant",
      rows[MUSE]["advice"]["role"] == "lane" and "background jobs" in rows[MUSE]["advice"]["why"], rows[MUSE]["advice"])
drills = {MUSE: {"score": 6, "of": 6, "pass": True}, M27: {"score": 1, "of": 6, "pass": False},
          M9: {"score": 1, "of": 6, "pass": False}}
bad = []
for uses in (["chat"], ["chat", "agent"], ["chat", "agent", "code"], ["docs"], ["vision"]):
    for pri in ("faster", "balanced", "best"):
        r = srv._adv_rank(HW, {"uses": uses, "priority": pri, "power": None}, prefix=18500, measured=False,
                          drills=drills, bg_wanted=True, env={})
        for p in [r["recommended"]] + r["alternatives"]:
            if p and MUSE in (p["primary"]["id"], (p["background"] or {}).get("id")):
                bad.append((uses, pri))
        bad += [(uses, pri, "wont") for w in r["wont"] if w["id"] == MUSE]
check("no plan has it, not even when it alone passed its test", not bad, bad)
check("a fresh Mac's own choice is not it", MUSE not in json.dumps(srv._adv_recommend_compat(64, [MUSE])["primary"]))

print("\n2. what it needs beside each assistant (64 GB)")
HERE_ |= set(rows)
pairs = {}
for pid in rows:
    if pid == MUSE:
        continue
    put(ACTIVE, pid + "\n")
    pairs[pid] = srv._adv_lane_pair(MUSE)
for pid, p in pairs.items():
    print("       %5.1f GB  %-5s %s" % (p["total_gb"], p["verdict"], pid))
known = [p for i, p in pairs.items() if i in srv._ADV_FACTS]
check("every pair stays under the soft ceiling", all(p["total_gb"] < srv.MLX_SOFT_GB == p["soft_gb"] for p in known), known)
big = [p for i, p in pairs.items() if "27B" in i or "35B" in i]
check("beside every 27B and 35B it is tight, and says so", len(big) >= 5 and
      all(p["verdict"] == "tight" and p["text"].startswith("Tight beside ") and "refused" in p["text"] for p in big), big)
check("beside the 9B it fits", pairs[M9]["verdict"] == "fits" and pairs[M9]["text"].startswith("Fits beside "), pairs[M9])
put(ACTIVE, M27 + "\n")
srv._widget_cache.clear()
rows = {m["id"]: m for m in srv.models_payload()["models"]}
check("the model list carries the pair for the assistant in use, and none for itself",
      rows[MUSE]["as_lane"]["text"] == pairs[M27]["text"] and "as_lane" not in rows[M27], rows[MUSE].get("as_lane"))
small = srv._adv_machine("Apple M4 Max", 36, 32, "MacBook Pro", True)
srv._adv_hw = lambda *a, **k: small
no = srv._adv_lane_pair(MUSE)
check("on a 36 GB Mac it does not fit beside the 27B, in plain words", no["verdict"] == "no"
      and no["text"].startswith("Does not fit beside Qwen3.8-27B"), no)

srv._adv_hw = lambda *a, **k: HW
put(os.path.join(DATA, "settings.json"), json.dumps({"advisor": {"uses": ["chat", "docs"], "priority": "balanced",
                                                              "saved_at": 1}}))
docs = srv._adv_lane_pair(MUSE)
check("the long documents the owner ticked are what makes it too much: the words say so",
      docs["verdict"] == "no" and "counts the long documents you ticked" in docs["text"], docs)
srv._adv_hw = lambda *a, **k: small
check("...and not where it does not fit without them either", srv._adv_lane_pair(MUSE)["verdict"] == "no"
      and "documents" not in srv._adv_lane_pair(MUSE)["text"], srv._adv_lane_pair(MUSE))
os.remove(os.path.join(DATA, "settings.json"))

print("\n3. Start")
fresh()
put(BG_MODEL, MUSE + "\n")
r, st = call("/api/bg-lane", {"action": "start"})
check("one that does not fit is refused with those words, and nothing was started",
      st == 409 and r["error"] == no["text"] and not mac.ops() and not os.path.exists(TOKEN), (st, r))
srv._adv_hw = lambda *a, **k: HW
for junk in ({}, {"action": "START"}, {"action": True}, {"action": ["start"]}):
    r, st = call("/api/bg-lane", junk)
    check("%s is a 400" % json.dumps(junk), st == 400 and not mac.ops(), (st, r))
HERE_.discard(MUSE)
r, st = call("/api/bg-lane", {"action": "start"})
check("a model that is not on this Mac is refused, never downloaded by the lane",
      st == 409 and "Download it first" in r["error"] and not mac.ops(), (st, r))
HERE_.add(MUSE)
HELD[0] = 33.0
r, st = call("/api/bg-lane", {"action": "start"})
check("no room for it NOW: refused, with both figures", st == 409 and "holds 33 GB" in r["error"]
      and "about 19 more" in r["error"] and not mac.ops(), (st, r))
for gb in (31.3, 34.0, 40.0):
    HELD[0] = gb
    srv._widget_cache.clear()
    r, st = call("/api/bg-lane", {"action": "start"})
    m = srv.models_payload()
    check("%s GB held: the button it names is asked for in the model menu, though nothing is over" % gb,
          st == 409 and "Free memory now in the model menu" in r["error"] and m["bg"].get("no_room") is True
          and m["mem"]["over"] is False, (st, r, m["bg"], m["mem"]))
    check("...and its limit is the page's", "may use %d GB here" % pairs[M27]["limit_gb"] in r["error"], r["error"])
with open(os.path.join(DASH, "index.html"), encoding="utf-8") as f:
    check("...under the name the menu gives it", ">Free memory now</button>" in f.read())
HELD[0] = 26.0
check("room again: the menu has no such button", "no_room" not in srv.models_payload()["bg"])
r, st = call("/api/bg-lane", {"action": "start"})
check("room for it: bootstrap, then kickstart, with a fresh token", st == 200 and r["started"] is True
      and mac.ops() == ["bootstrap", "kickstart"] and os.path.exists(TOKEN), (st, r, mac.calls))
check("it touches the background job and no other", all(srv.BGL_LABEL in " ".join(c) for c in mac.calls if c[0] == "launchctl"), mac.calls)
check("the assistant is what it was", open(ACTIVE).read().strip() == M27 and not os.path.exists(srv.MODEL_START_TOKEN))
fresh()
mac.fail = "bootstrap"
r, st = call("/api/bg-lane", {"action": "start"})
check("launchd refuses: said, and no token is left behind", st == 500 and "did not start" in r["error"]
      and not os.path.exists(TOKEN) and call("/api/bg-lane")[0]["state"] == "off", (st, r))
fresh()
os.rename(srv.BGL_PLIST, srv.BGL_PLIST + ".x")
r, st = call("/api/bg-lane", {"action": "start"})
check("no service installed: says which command", st == 500 and "install-services.sh" in r["error"], r)
os.rename(srv.BGL_PLIST + ".x", srv.BGL_PLIST)
srv._bgl_lock.acquire()
r, st = call("/api/bg-lane", {"action": "stop"})
srv._bgl_lock.release()
check("one start or stop at a time", st == 409 and not mac.ops(), r)

print("\n4. the states, and Stop")
fresh()
check("off, until it is started", call("/api/bg-lane")[0]["state"] == "off")
call("/api/bg-lane", {"action": "start"})
check("starting while its process loads", call("/api/bg-lane")[0]["state"] == "starting")
check("...and /api/models says so too", srv.models_payload()["bg"]["state"] == "starting")
mac.up = True
g = call("/api/bg-lane")[0]
check("running once it answers", g["state"] == "running" and g["online"] is True and g["model"] == MUSE, g)
n = len(mac.ops())
r, st = call("/api/bg-lane", {"action": "start"})
check("Start on a running lane starts nothing", r.get("already") is True and len(mac.ops()) == n, r)
put(os.path.join(TMP, "mlx-bg.log"), "x")
srv._CX_LOG_BG = os.path.join(TMP, "mlx-bg.log")
check("the advisor counts it", srv._advr_lane_runs() is True)
srv._widget_cache.clear()
over = {m["id"]: (m["advice"] or {}).get("beside_lane") for m in srv.models_payload()["models"]}
check("no assistant is too much beside it on this Mac, so none says so", not any(over.values()), over)
srv._adv_hw = lambda *a, **k: small
srv._widget_cache.clear()
over = {m["id"]: (m["advice"] or {}).get("beside_lane") for m in srv.models_payload()["models"]}
check("on a 36 GB Mac the 27B says what it needs beside it, before a switch", "Stop it first" in (over[M27] or ""), over)
srv._adv_hw = lambda *a, **k: HW
r, st = call("/api/bg-lane", {"action": "stop"})
check("Stop: the job is booted out and it is off", st == 200 and r["state"] == "off" and mac.ops()[-1] == "bootout", (st, r))
check("...and the advisor stops counting it", os.path.exists(STOPPED) and srv._advr_lane_runs() is False)
call("/api/bg-lane", {"action": "start"})
os.utime(STOPPED if os.path.exists(STOPPED) else TOKEN, None)
check("...until the next Start", not os.path.exists(STOPPED) and srv._advr_lane_runs() is True)
os.remove(TOKEN)
mac.alive = False
srv._bgl_asked["at"] -= srv.BGL_SPAWN_S + 1
g = call("/api/bg-lane")[0]
check("its process went away before it answered: failed, and where to look", g["state"] == "failed" and "mlx-bg.log" in g["error"], g)
fresh()
mac.loaded = mac.up = mac.alive = True
put(srv.ONB_BG_PENDING, M9 + "\n")
g = call("/api/bg-lane")[0]
check("a model chosen while another runs is named as the next one", g["model"] == MUSE and g["next"] == M9, g)
srv._onb_bg_health_model = lambda: MUSE
put(BG_MODEL, MUSE + "\n")
r, st = call("/api/onboarding/apply", {"background": M9})
note = r["applied"].get("background_note") or ""
check("...and the note names both by their names", "running Muse Glimmer 1.5 30B right now" in note
      and "Qwen3.5-9B takes over" in note and "/" not in note, r)
srv._onb_bg_health_model = lambda: None
r, st = call("/api/bg-lane", {"action": "stop"})
check("...and is the one that is set after Stop", r["model"] == M9 and r["next"] is None, r)
fresh()
mac.up = mac.alive = True
srv._bgl_ctl = lambda *a: types.SimpleNamespace(returncode=3, stdout="", stderr="")
srv.BGL_STOP_WAIT_S = 0.0
r, st = call("/api/bg-lane", {"action": "stop"})
check("one that does not stop is never called stopped", st == 500 and "still running" in r["error"] and not os.path.exists(STOPPED), r)
srv._bgl_ctl = lambda *a: srv.subprocess.run(["launchctl"] + list(a))

print("\n5. nothing else starts it")
fresh()
srv._mlx_start = lambda *a, **k: True
srv._mlx_primary_down = lambda *a, **k: True
srv.agent_power(True)
srv.agent_power(False)
r, st = call("/api/onboarding/apply", {"background": MUSE})
check("choosing it writes bg-model and leaves the assistant alone", r.get("applied", {}).get("background_lane") == MUSE
      and open(BG_MODEL).read().strip() == MUSE and open(ACTIVE).read().strip() == M27, r)
check("pause, resume and choosing never touch the background job", not [c for c in mac.calls if srv.BGL_LABEL in " ".join(c)]
      and not os.path.exists(TOKEN), mac.calls)
users = [f for f in sorted(os.listdir(DASH)) if f.endswith(".py") and f != "aux_bglane.py"
         and ("_bgl_start" in open(os.path.join(DASH, f), encoding="utf-8").read()
              or "_bgl_launch" in open(os.path.join(DASH, f), encoding="utf-8").read())]
check("no other module calls its Start", users == [], users)

print("\n6. background work uses the lane while the assistant is asleep")
for paused, online, up, want in ((False, False, True, True), (True, False, True, True), (False, True, False, True),
                                 (True, True, False, False), (False, False, False, False)):
    srv.agent_paused = lambda paused=paused: paused
    ONLINE[0], mac.up = online, up
    srv._widget_cache.clear()
    got = (srv.background_model_up(), srv._wt_model_up(), srv._fy_model_ok())
    check("paused=%s assistant=%s lane=%s -> %s" % (paused, online, up, want), got == (want,) * 3, got)

waits = []


def no_answer(req, timeout=None, **k):
    waits.append((json.loads(req.data)["max_tokens"], timeout))
    raise OSError("no model here")


srv.background_model_up = lambda: True
real_open, srv.urllib.request.urlopen = srv.urllib.request.urlopen, no_answer
srv._brief_synthesize("draft")
srv._intel_curate([{"title": "a", "source": "b", "url": "https://example.com/a"}])
srv._fy_model_pass([], {"entries": {}, "people": []})
srv.urllib.request.urlopen = real_open
check("each waits long enough for Muse to think and to write all it may (about 20 a second)",
      len(waits) == 3 and all(t >= (n + 2048) / 20 for n, t in waits), waits)

print("\n7. mlx-server-bg.sh")


def bg_sh(files, env=None):
    with tempfile.TemporaryDirectory(prefix="hermes-bg-sh-") as d:
        dd = os.path.join(d, ".hermes", "dashboard")
        vb = os.path.join(d, ".hermes", "mlx-vlm-venv", "bin")
        fb = os.path.join(d, "bin")
        for x in (dd, vb, fb):
            os.makedirs(x)
        for k, v in files.items():
            put(os.path.join(dd, k), v)
        for p, body in ((os.path.join(vb, "python"), '#!/bin/bash\necho "EXEC $* apc=$APC_EXACT_CACHE_ENTRIES"\n'),
                        (os.path.join(fb, "python3"), '#!/bin/bash\nexec "%s" "$@"\n' % sys.executable)):
            put(p, body)
            os.chmod(p, 0o755)
        e = {"HOME": d, "PATH": fb + ":/usr/bin:/bin:/usr/sbin:/sbin"}
        for k in ("PYTHONPATH", "HERMES_TESTS_OFFLINE"):
            if os.environ.get(k):
                e[k] = os.environ[k]
        r = real_sub.run(["/bin/bash", os.path.join(REPO, "mlx-server-bg.sh")], capture_output=True, text=True, env=e, timeout=60)
        return r.stdout + r.stderr, os.path.exists(os.path.join(dd, "model-start-ok-bg"))


roster = json.dumps({"models": [stored]})
out, _ = bg_sh({"model-autostart-off": "", "bg-model": MUSE, "models.json": roster})
check("without the owner's token it loads nothing", "EXEC" not in out and "not loading the model" in out, out)
out, left = bg_sh({"model-autostart-off": "", "model-start-ok-bg": "1", "bg-model": MUSE, "models.json": roster})
check("with it, once: Muse through the launcher that has its reader", "mlx-vlm-launch.py --model %s " % MUSE in out and not left, out)
check("...thinking off, which is short thinking, as on the assistant's side", "EXEC" in out and "--enable-thinking" not in out
      and "--thinking-budget" not in out and "--draft-model" not in out, out)

print("TESTS %d passed %d failed" % (PASSES[0], len(FAILS)))
sys.exit(1 if FAILS else 0)
