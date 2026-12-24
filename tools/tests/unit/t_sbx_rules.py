#!/usr/bin/env python3
"""The sandbox computer: may a session start? (dashboard/aux_sandbox.py)

  * every line of the list, its code, its sentence, and the order;
  * the list again, complete, when an approved goal has waited for its chat:
    a drill, a Pause or a "Never" that began meanwhile stops the start;
  * a session and a model test exclude each other, from both sides;
  * ten in a day, also when the dashboard restarted, and a minute between two;
  * with OrbStack off the docker program is not started once.
"""
import json
import os
import subprocess
import sys
import threading
import time

_HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get("HERMES_REPO") or os.path.dirname(os.path.dirname(os.path.dirname(_HERE)))
sys.path.insert(0, os.path.join(REPO, "tools", "tests", "lib"))
import fake_docker as fake  # noqa: E402

N = [0, 0]


def ck(name, cond, extra=""):
    N[0 if cond else 1] += 1
    print("  ok   %s" % name if cond else "  FAIL %s %r" % (name, extra), flush=True)


b = fake.Bench(REPO, setup=False)
S, X, M = b.S, b.box, fake.FakeModel
import permissions  # noqa: E402  (server.py loaded it from dashboard/)

S.evals_power = lambda: {"ac": True, "battery": False, "pct": 100}      # the evals refuse on battery first
GOAL = "Find the opening hours of the library"
DONE = [b.OPEN, b.DONE]


class swap:
    """server.<name> replaced for a while; None = it is missing."""
    def __init__(self, **k):
        self.k = k

    def __enter__(self):
        self.old = {n: S.__dict__[n] for n in self.k}
        for n, v in self.k.items():
            if v is None:
                del S.__dict__[n]
            else:
                S.__dict__[n] = v

    def __exit__(self, *a):
        S.__dict__.update(self.old)


class tier:
    """The owner's choice in the Trust panel, for this one key."""
    def __init__(self, t):
        self.t = t

    def __enter__(self):
        self.old = permissions.decide
        permissions.decide = lambda ap, *a, **k: ({"tier": self.t} if ap.get("pattern_key") == "sandbox-computer" else self.old(ap, *a, **k))

    def __exit__(self, *a):
        permissions.decide = self.old


def no(name, error, code, message, source="page", goal=GOAL):
    """Refused, with exactly this; nothing was started or counted."""
    run = S._SBX["run"]
    if source == "page":
        r, c = b.post("start", {"goal": goal})
    elif source == "request":
        r, c = b.post("start", {"ask": goal})
    else:
        r = S._sbx_card_approved(goal, {"done": True, "ok": True})
        ck(name, r == "The sandbox computer does not start: " + message and S._SBX["run"] == run and fake.calls(b.home) == [], r)
        return
    ck(name, r == {"ok": False, "error": error, "message": message} and c == code and S._SBX["run"] == run and not S._sbx_running()
       and fake.calls(b.home) == [], (r, c))


print("== the list")
b.fresh()
no("not set up", "off", 409, "Not set up.")
no("not set up, from a chat", "off", 409, "Not set up.", "chat")
b.setup()
with open(X.SETUP_FILE) as f:
    good = f.read()
with open(X.SETUP_FILE, "w") as f:
    f.write(good.replace('"proto": 1', '"proto": 2').replace('"proto":1', '"proto":2'))
no("another protocol", "off", 409, "Not set up.")
ck("the page says what to do", b.view()["state"] == "stale" and b.view()["cmd"].endswith("tools/sandbox.sh setup"), b.view())
b.setup()
for g in (None, 5, ["x"], {"a": 1}, True):
    no("a goal that is no text: %r" % (g,), "bad_type", 400, "The goal must be text.", goal=g)
for g in ("", "  \n ", "x" * 1001):
    no("a bad goal: %r" % g[:5], "bad_goal", 400, X.check_goal(g, "page")[1], goal=g)
no("a bad goal from a chat", "", 0, X.check_goal("two\nlines", "tool")[1], "chat", "two\nlines")
no("a password from a chat", "", 0, "The goal looks like it holds a password or key.", "chat", "Sign in, my password is hunter2abc")
with swap(_ml_looks_secret=None):
    no("nobody can check for a password", "", 0, "The goal looks like it holds a password or key.", "chat")
with swap(_ml_looks_secret=lambda t: 1 / 0):
    no("the check fails", "", 0, "The goal looks like it holds a password or key.", "chat")
no("a waiting goal that is gone", "ask_gone", 409, "That request is no longer waiting.", "request", "0" * 32)
with tier("never"):
    no("Trust says never", "never", 403, "Your Trust settings do not allow it.")
    no("Trust says never, from a chat", "never", 403, "Your Trust settings do not allow it.", "chat")
    ck("and nothing can be asked for either", b.post("ask", {"goal": GOAL})[1] == 403)
SAY = "The Flight Recorder is not available, so it does not start."
for name, k in (("no recorder", {"recorder_record_local": None}), ("it cannot count", {"recorder_count_local": lambda *a: None}),
                ("no counter", {"recorder_count_local": None}), ("it cannot write", {"recorder_record_local": lambda *a, **q: {"ok": False}}),
                ("it raises", {"recorder_record_local": lambda *a, **q: 1 / 0})):
    with swap(**k):
        r, c = b.post("start", {"goal": GOAL})
        ck(name, (r, c) == ({"ok": False, "error": "no_recorder", "message": SAY}, 503) and not S._sbx_running() and fake.calls(b.home) == [], (r, c))
        ck("and the page is ready again", b.view()["state"] == "ready", b.view()["state"])
b.on["paused"] = True
no("paused", "paused", 409, "The agent is paused. Resume it first.")
b.on.update(paused=False, pausing=True)
no("being paused", "paused", 409, "The agent is paused. Resume it first.")
b.on["pausing"] = False
b.busy = True
no("a chat reply is being written", "chat", 409, "A chat reply is being written. Try again after it.")
b.busy = False
for st in ("_EV_STATE", "_PRO_STATE"):
    S.__dict__[st]["running"], old = True, S.__dict__[st].get("running")
    no("a model test runs (%s)" % st, "test", 409, "A model test is running. Try again after it.")
    S.__dict__[st]["running"] = old
ck("nothing of all that was counted", S._sbx_starts() == 0 and not [r for r in b.rows() if r[0].endswith("-start")], b.rows())

print("== a session is running")
b.fresh([M.hang(60)])
ck("one starts", b.start(GOAL)[1] == 200 and b.until(lambda: b.model.seen))
n = len(fake.calls(b.home))
r, c = b.start(GOAL)
ck("no second one", (r["error"], c, r["message"]) == ("busy", 409, "A session is already running."), r)
ck("not from a chat either", S._sbx_card_approved(GOAL, {"done": True, "ok": True}) == "The sandbox computer does not start: A session is already running.")
with swap(_model_registry=lambda: [{"id": "x/y"}], _model_downloaded=lambda mid: True):
    r = S._pro_drill_post(S.RouteCtx({}, {"model_id": "x/y"}, "/", {}))
ck("the drill may not start", r == {"ok": False, "error": "The sandbox computer is working. Try again after it."} and not S._PRO_STATE["running"], r)
ck("the evals may not start", "The sandbox computer is working. Try again after it." in S.evals_run().values()
   and not S._EV_STATE["running"], S.evals_run())
ck("nor the evals' own clock", S._ev_can_run() is not None and "sandbox" in str(S._ev_can_run()), S._ev_can_run())
r = S._upd_apply(S.RouteCtx({}, {}, "/", {})) if "_upd_apply" in S.__dict__ else None
ck("an update asks first", isinstance(r, tuple) and r[1] == 409 and r[0]["reason"] == "chat_busy" and r[0]["busy"] is True and r[0]["error"]
   == "The sandbox computer is working. Updating now ends its session. Wait for it to finish, or choose Update anyway.", r)
ck("no background text is written, no prompt is warmed", S._briefing_skip_reason(9999) == "the sandbox computer is working"
   and S._prewarm_skip_reason() == "the sandbox computer is working", (S._briefing_skip_reason(9999), S._prewarm_skip_reason()))
b.post("stop")
b.idle()
ck("after it they may again", "sandbox" not in str(S._ev_can_run()) and S._prewarm_skip_reason() != "the sandbox computer is working")

print("== a minute between two")
no0 = len(fake.calls(b.home))
r, c = b.start(GOAL)
ck("too soon", (r["error"], c, r["message"]) == ("gap", 429, "Wait a minute between two sessions.") and len(fake.calls(b.home)) == no0, r)
b.fast += X.GAP_S - 2
ck("still too soon", b.start(GOAL)[0].get("error") == "gap")
b.fast += 3
b.model.script(*DONE)
ck("a minute after the end", b.start(GOAL)[1] == 200 and b.idle() and b.view()["state"] == "finished", b.view())

print("== first come, first served")
b.fresh([M.hang(60)])
got = []
ts = [threading.Thread(target=lambda: got.append(b.start(GOAL)[1])) for _ in range(12)]
[t.start() for t in ts]
[t.join() for t in ts]
ck("twelve at once: one session", sorted(got) == [200] + [409] * 11, got)
b.post("stop")
b.idle()
b.fresh([M.hang(60)])
got, S._EV_STATE["running"] = [], False


def both(f):
    got.append(f())


real, S._EV_LOCK = S._EV_LOCK, S._EV_LOCK
with real:                              # the evals are inside their own check just now
    t = threading.Thread(target=lambda: both(lambda: b.start(GOAL)[0].get("error")))
    t.start()
    time.sleep(0.3)
    early = list(got)
    S._EV_STATE["running"] = True       # and they claim
t.join()
S._EV_STATE["running"] = False
ck("the check waits for the evals' lock, then sees them", early == [] and got == ["test"], (early, got))

print("== from a chat")


def chat(answers=DONE):
    b.fresh(answers)
    job = {"done": False, "ok": False}
    return job, S._sbx_card_approved(GOAL, job)


job, say = chat()
time.sleep(0.5)
v = b.view()
ck("it waits for the reply", say == "The sandbox computer starts when this reply ends." == S.hermes_rpc.SANDBOX_STARTS and v["state"] == "queued" and v["can_stop"]
   and v["line"] == "Starts when the chat reply ends" and v["from"] == "chat" and fake.calls(b.home) == [], (say, v["state"]))
ck("a model test sees it already", "sandbox" in str(S._ev_can_run()))
b.busy = True                           # the turn it was asked in is still a running chat
job.update(done=True, ok=True)
b.busy = False
b.idle()
v = b.view()
ck("then it runs", v["state"] == "finished" and v["from_line"] == "Started from a chat" and v["goal"] == GOAL, v["line"])
ck("and it is counted as from a chat", [r[5] for r in b.rows() if r[0].endswith("-start")][-1] == "Started from a chat")
for name, end in (("the turn was stopped", {"done": True, "ok": False, "stopped": True}), ("the turn failed", {"done": True, "ok": False}),
                  ("a stopped turn that says ok", {"done": True, "ok": True, "stopped": True})):
    job, say = chat()
    job.update(end)
    b.idle()
    ck("%s: the goal is dropped" % name, b.view()["state"] == "ready" and fake.calls(b.home) == [], b.view()["line"])
for name, first in (("while the reply ends", True), ("while the reply is being saved", False)):
    # hermes_rpc gives these two the same end: ok, and a Stop that was accepted
    job, say = chat()
    rows = len(b.rows())
    job.update(id="j", submit_claimed=True, state="running" if first else "done")
    if not first:
        job["ok"] = True
    got = S._chat_stop(job, "chat-x")
    job["ok"] = True
    time.sleep(0.4)                     # it is not over before the reply is
    early = b.view()["state"]
    job["done"] = True
    b.idle()
    v = b.view()
    ck("Stop %s was accepted: nothing starts, and the page says so" % name, got == ({"ok": True, "stopping": True}, 200) and early == "queued"
       and v["state"] == "stopped" and fake.calls(b.home) == [] and len(b.rows()) == rows, (got, early, v["state"], fake.calls(b.home)))


def queued(name, change, back, line):
    job, say = chat()
    change()
    job.update(done=True, ok=True)
    b.idle()
    back()
    v = b.view()
    ck("%s while it waited: it does not start, and says why" % name, v["state"] == "failed" and v["line"] == line
       and fake.calls(b.home) == [], (v["state"], v["line"], fake.calls(b.home)))


for st in ("_EV_STATE", "_PRO_STATE"):
    queued("a model test began (%s)" % st, lambda: S.__dict__[st].update(running=True), lambda: S.__dict__[st].update(running=False),
           "A model test is running. Try again after it.")
queued("Pause was pressed", lambda: b.on.update(paused=True), lambda: b.on.update(paused=False), "The agent is paused. Resume it first.")
t = tier("never")
queued("Trust was set to never", t.__enter__, t.__exit__, "Your Trust settings do not allow it.")
queued("another chat began", lambda: setattr(b, "busy", True), lambda: setattr(b, "busy", False), "A chat reply is being written. Try again after it.")
queued("the setup was removed", lambda: os.remove(X.SETUP_FILE), b.setup, "Not set up.")
old = X.QUEUE_S
X.QUEUE_S = 0.8
job, say = chat()
b.idle()
ck("a reply that never ends", b.view()["state"] == "failed" and b.view()["line"] == "A chat reply is being written. Try again after it."
   and fake.calls(b.home) == [])
X.QUEUE_S = old
ck("a goal that is not exactly what the card showed", "does not start" in S._sbx_card_approved(GOAL + "\u200b", {"done": True, "ok": True})
   and not S._sbx_running())

print("== OrbStack is off")
os.environ["HERMES_SBX_SOCK"], old = os.path.join(b.home, "none"), os.environ["HERMES_SBX_SOCK"]
b.fresh(DONE)
v = b.view()
ck("the page says so", v["state"] == "noengine" and v["cmd"] == "open -a OrbStack"
   and v["line"] == "A throwaway computer with a web browser, separate from this Mac. OrbStack is not running. To start it, run:" and v["can_start"] is False, v)
b.start(GOAL)
b.idle()
v = b.view()
ck("a start all the same ends with a sentence", v["state"] == "failed" and v["line"] == "OrbStack is not running.", v["line"])
S._sbx_boot(0)
ck("the docker program was not started once", fake.calls(b.home) == [] and b.model.seen == [], fake.calls(b.home))
os.environ["HERMES_SBX_SOCK"] = old

print("== the image is gone")
b.fresh(DONE, {"image": [{"code": 1, "err": "Error: No such image: x"}]})
b.start(GOAL)
b.idle()
v = b.view()
ck("it needs a rebuild", v["state"] == "stale" and v["line"] == "A throwaway computer with a web browser, separate from this Mac. It needs a rebuild. In Terminal, run:" and "run-gate" not in [c["verb"] for c in fake.calls(b.home)], v)
ck("and does not start until then", b.start(GOAL)[0].get("error") == "off")
time.sleep(1.1)
b.setup()
ck("a new setup counts at once", b.view()["state"] == "ready")
b.fresh(DONE, {"image": [{"out": '{"Id":"%s","Config":{"Labels":{}}}' % b.IMG}]})
b.start(GOAL)
b.idle()
ck("an image without our marks", b.view()["state"] == "stale")
b.fresh(DONE, {"image": [{"code": 1, "err": "Cannot connect to the Docker daemon"}]})
b.start(GOAL)
b.idle()
ck("docker that fails is not a missing image", b.view()["state"] == "failed" and "Docker did not answer" in b.view()["line"], b.view()["line"])

print("== ten in a day")
home = os.path.join(b.home, "second")
child = """
import sys
sys.path.insert(0, %r)
import fake_docker as F
b = F.Bench(%r, home=%r)
b.box.GAP_S = 0
b.model.script({"action": "done", "result": "x"})
for i in range(int(sys.argv[1])):
    r, c = b.start("Find it")
    print(c, r.get("error", ""), r.get("message", ""), flush=True)
    b.idle()
if len(sys.argv) > 2:
    b.fast = 86400 + 5
    print("tomorrow", b.start("Find it")[1], flush=True)
    b.idle()
""" % (os.path.join(REPO, "tools", "tests", "lib"), REPO, home)


def spawn(*words):
    p = subprocess.run([sys.executable, "-c", child] + list(words), capture_output=True, text=True, timeout=120)
    return p.stdout.strip().split("\n")


out = spawn("6")
ck("six", [x.split()[0] for x in out] == ["200"] * 6, out)
out = spawn("5")
ck("after a restart four more, then no", [x.split()[0] for x in out] == ["200"] * 4 + ["429"] and out[-1] == "429 day Ten sessions in one day is the limit.", out)
out = spawn("1", "x")
ck("still no after another restart; tomorrow again", out[0].startswith("429 day") and out[1] == "tomorrow 200", out)
b.fresh()
S._SBX["starts"] = [S._sbx_mono()] * 10
ck("starts of this process count without the recorder's rows", b.start(GOAL)[0].get("error") == "day")
S._SBX["starts"] = []
r = S.recorder_count_local("sbx-", "-start", 0)
with open(os.path.join(X.SBX_DIR, "last.json"), "w") as f:
    json.dump({"v": 1, "state": "finished", "steps": 0, "seconds": 0, "at": 0, "from": "page"}, f)
ck("last.json is not a count", S._sbx_starts() == r, (S._sbx_starts(), r))

b.finish(*N)
