#!/usr/bin/env python3
"""The sandbox computer's docker half (dashboard/sandbox_box.py), with a
pretend docker (lib/fake_docker.py). No container, no engine, no dashboard.

  * a docker program that hangs, floods, leaves children behind or ignores its
    input never holds us longer than its limit, and Stop is noticed at once;
  * a container lives exactly as long as our end of its input, also when the
    dashboard is killed;
  * the engine is asked first: docker is never started while OrbStack is off;
  * a session that ends removes both containers, and only what is ours.
"""
import atexit
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time

_HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get("HERMES_REPO") or os.path.dirname(os.path.dirname(os.path.dirname(_HERE)))
sys.path[:0] = [os.path.join(REPO, "tools", "tests", "lib"), os.path.join(REPO, "dashboard")]
import fake_docker as fake  # noqa: E402

HOME = tempfile.mkdtemp(prefix="sbxd")
atexit.register(shutil.rmtree, HOME, True)
os.environ["HOME"] = HOME
ENGINE = fake.FakeEngine()
os.environ.update(HERMES_TESTS_OFFLINE="1", HERMES_SBX_DOCKER=fake.install(HOME), HERMES_SBX_SOCK=ENGINE.path)
import sandbox_box as b  # noqa: E402

N = [0, 0]
IMG, SID, OWN = "sha256:" + "a" * 64, "0123456789ab", None


def ck(name, cond, extra=""):
    N[0 if cond else 1] += 1
    print("  ok   %s" % name if cond else "  FAIL %s %r" % (name, extra), flush=True)


def sh(s):
    return ["/bin/sh", "-c", s]


def T(f):
    t = time.monotonic()
    return f(), time.monotonic() - t


def until(f, s=5):
    end = time.monotonic() + s
    while not f() and time.monotonic() < end:
        time.sleep(0.02)
    return bool(f())


OWN = b.own_tag(b.DATA_DIR)
ck("everything is below the scratch home", b.HOME == HOME and b.SBX_DIR.startswith(HOME))

# ------------------------------------------------------------------ one call
print("== one call")
r, t = T(lambda: b.call(sh("cat; echo e >&2; exit 3"), 5, b"x" * 300000, cap=1 << 20))
ck("input, output, errors and the code come back", r == (3, b"x" * 300000, "e\n", ""), (r[0], len(r[1]), r[2:]))
r, t = T(lambda: b.call(sh("sleep 60"), 1))
ck("a hang ends at the limit", r[3] == "time" and r[0] == -1 and t < 2, (r, t))
r, t = T(lambda: b.call(sh("trap '' TERM; sleep 60 & sleep 60"), 1))
ck("children and a deaf program too", r[3] == "time" and t < 2.5, (r, t))
r, t = T(lambda: b.call(sh("yes"), 5, cap=100000))
ck("a flood ends at the cap", r[3] == "size" and len(r[1]) == 100000 and t < 2, (r[3], t))
r, t = T(lambda: b.call(sh("yes >&2"), 5))
ck("a flood of errors too", r[3] == "size" and len(r[2]) <= 2000 and t < 2, (r[3], t))
r, t = T(lambda: b.call(sh("exec <&-; sleep 0.2; echo ok"), 5, b"y" * 500000))
ck("a program that ignores its input", r[1] == b"ok\n" and r[3] == "", (r, t))
r, t = T(lambda: b.call(sh("exec >&- 2>&-; sleep 60"), 1))
ck("closed pipes, still running", r[3] == "time" and t < 2.5, (r, t))
mark = os.path.join(HOME, "mark")
r, t = T(lambda: b.call(sh("(sleep 2; echo x > '%s') & exit 0" % mark), 1))
time.sleep(1.8)
ck("a child left behind is ended too", r[3] == "time" and not os.path.exists(mark), r)
ev = threading.Event()
threading.Timer(0.5, ev.set).start()
t0 = time.monotonic()
try:
    b.call(sh("sleep 60"), 30, stop=ev)
    ck("Stop", False)
except b.Stopped:
    ck("Stop is noticed at once", time.monotonic() - t0 < 1, time.monotonic() - t0)
try:
    b.call(sh("echo x > '%s'" % mark), 5, stop=ev)
    ck("nothing starts after Stop", False)
except b.Stopped:
    ck("nothing starts after Stop", not os.path.exists(mark))
r = b.call(sh("env"), 5)
ck("only PATH and HOME are handed on", {x.split("=")[0] for x in r[1].decode().split()} <= {"PATH", "HOME", "PWD", "SHLVL", "_"}, r[1])

# ------------------------------------------------------------------ the life line
print("== the life line")
lines, end = [], threading.Event()
h = b.Tether(sh('read a; echo "{\\"got\\":\\"$a\\"}"; echo junk; echo "[1]"; cat >/dev/null; echo "{\\"bye\\":1}"'),
             lines.append, end.set, b"cfg\n")
ck("the first line goes in, only JSON objects come out", until(lambda: lines) and not end.wait(0.3) and lines == [{"got": "cfg"}], lines)
h.cut()
ck("closing it ends the program", end.wait(2) and lines[-1] == {"bye": 1}, lines)
lines, end = [], threading.Event()
h = b.Tether(sh("head -c 9000 /dev/zero | tr '\\0' x; sleep 30"), lines.append, end.set)
ck("a line without an end stops the reading", end.wait(2) and lines == [])
h.drop()
ck("drop ends the program", h.p.poll() is not None)
h = b.Tether(sh("echo oops >&2; exit 3"), print, lambda: None)
h.p.wait(2)
ck("what docker said is kept for matching", h.words() == "oops\n", h.words())
# the dashboard is killed hard: the child's input ends by itself
code = ("import sys,time;sys.path.insert(0,%r);import sandbox_box as b;"
        "b.Tether(['/bin/sh','-c','cat >/dev/null; echo gone > %s'],print,lambda:0);print('up',flush=True);time.sleep(60)"
        % (os.path.join(REPO, "dashboard"), mark))
p = subprocess.Popen([sys.executable, "-c", code], stdout=subprocess.PIPE)
p.stdout.readline()
time.sleep(0.2)
p.kill()
p.wait()
ck("a killed dashboard ends its containers", until(lambda: os.path.exists(mark)))

# ------------------------------------------------------------------ the engine
print("== the engine is asked first")
ck("it answers", b.engine_up() is True)
off = os.path.join(HOME, "none")
r, t = T(lambda: b.engine_up(off))
ck("no socket: off, at once", r is False and t < 0.1 and b._engine(off) == "off", t)
for mode in ("silent", "error"):
    e = fake.FakeEngine(mode)
    r, t = T(lambda: b.engine_up(e.path, 0.5))
    ck("%s: not up, within the limit" % mode, r is False and t < 0.9 and b._engine(e.path, 0.3) == "silent", (r, t))
    e.stop()
fake.forget(HOME)
os.environ["HERMES_SBX_SOCK"] = off
ck("off: nothing is left, and docker is not started", b.sweep(OWN) == 0 and fake.calls(HOME) == [])
c = b.Computer(IMG, SID, OWN)
c.gate = b.Tether(sh("cat"), print, lambda: None)
ck("off at the end of a session: both are gone, docker is not started", c.end() is True and fake.calls(HOME) == [])
os.environ["HERMES_SBX_SOCK"] = ENGINE.path
os.environ["HERMES_TESTS_OFFLINE"] = "0"
ck("outside the tests they are ignored", b.sock_path() == HOME + "/.orbstack/run/docker.sock"
   and b.docker_bin() != os.environ["HERMES_SBX_DOCKER"])
os.environ["HERMES_TESTS_OFFLINE"] = "1"

# ------------------------------------------------------------------ one computer
print("== one computer, from run to gone")
F = lambda r, **k: json.dumps(dict({"t": r}, **k))  # noqa: E731


def begin(acts=None, stop=None, limit=8, end=True):
    """-> (what start() raised or "", the Computer, seconds)"""
    fake.forget(HOME)
    fake.plan(HOME, acts)
    c, t = b.Computer(IMG, SID, OWN, stop=stop), time.monotonic()
    try:
        c.start(limit)
        got = ""
    except (b.Trouble, b.Stopped) as e:
        got = str(e) or type(e).__name__
    t = time.monotonic() - t
    if end:
        c.gone = c.end()
    return got, c, t


got, c, t = begin(end=False)
ck("both start", got == "" and c.see is True and len(fake.alive(HOME)) == 2, got)
ck("the guard learns this Mac's networks", "127.0.0.0/8" in json.loads(fake.calls(HOME, "run-gate")[0]["stdin"])["deny"])
r = c.step({"v": 1, "op": "look", "t": 5, "pic": True}, 5)
ck("a step", r and r["ok"] and r["look"]["png"])
ck("its request goes in as JSON", json.loads(fake.calls(HOME, "exec")[0]["stdin"])["op"] == "look")
ck("the end: gone, no files left", c.end() is True and until(lambda: not fake.alive(HOME)) and os.listdir(b.RUN_DIR) == [])
ck("kill, remove, look again", [x["verb"] for x in fake.calls(HOME)][-3:] == ["kill", "rm", "ps"], fake.calls(HOME)[-3:])

for name, acts, want in (
        ("the guard never says it is up", {"run-gate": [{"lines": [], "live": True}]}, "guard"),
        ("the guard ends at once", {"run-gate": [{"lines": [F("end", why="setup")]}]}, "guard"),
        ("the name is taken", {"run-gate": [{"code": 125, "lines": [], "err": 'Conflict. The container name "/hermes-sbx-gate" is already in use'}]}, "name"),
        ("the browser is dead", {"run-box": [{"lines": [F("stage", p="screen"), F("dead", p="browser")], "live": True}]}, "browser"),
        ("the window manager is dead", {"run-box": [{"lines": [F("dead", p="window")]}]}, "window"),
        ("the relay is dead", {"run-box": [{"lines": [F("dead", p="relay")], "live": True}]}, "relay"),
        ("the controls are dead", {"run-box": [{"lines": [F("dead", p="controls")], "live": True}]}, "controls"),
        ("another protocol", {"run-box": [{"lines": [F("ready", proto=2, see=True)], "live": True}]}, "wrong"),
        ("garbage, then the end", {"run-box": [{"lines": ["\x00\xff{", "[]", "7", '{"t":5}'], "code": 0}]}, "wrong"),
        ("the check does not fit", {"inspect": [{"out": "{}"}]}, "wrong"),
        ("the check is garbage", {"inspect": [{"out": "\x00not json"}]}, "wrong"),
        ("the check fails", {"inspect": [{"err": "Error: No such object", "code": 1}]}, "wrong"),
        ("no ID was written", {"run-gate": [{"nocid": True}]}, "guard")):
    old, b.GATE_S = b.GATE_S, 1
    got, c, t = begin(acts)
    b.GATE_S = old
    ck("%s: %s" % (name, want), got == want and until(lambda: not fake.alive(HOME)) and t < 4, (got, t))
got, c, t = begin({"run-box": [{"lines": [F("stage", p="screen"), F("stage", p="controls")], "live": True}]}, limit=1.5)
ck("too slow, twice: the part it was starting is named", got == "controls" and 3 <= t < 5, (got, t))
got, c, t = begin({"run-box": [{"lines": ["\x00\xff{", "[]", '{"t":"stage","p":"evil"}'], "live": True}]}, limit=1.5)
ck("only garbage, and it stays: the limit ends it, and no part is blamed", got == "box" and t < 5, (got, t))

print("== a start that fails is tried once more")
GOOD = {"default": True}
for p in b.PARTS:
    seen = []
    got, c, t = begin({"run-box": [{"lines": [F("stage", p="screen"), F("dead", p=p)]}, GOOD]}, end=False)
    v = [x["verb"] for x in fake.calls(HOME)]
    ck("%s fails once: the second start is good, and two new ones are up" % p, got == "" and c.failed == [p] and c.ready
       and len(fake.alive(HOME)) == 2 and v.count("run-gate") == v.count("run-box") == 2, (got, c.failed, v))
    ck("%s: docker said the first two are gone before the second began" % p, v[4:].index("ps") < v[4:].index("run-gate")
       and set(fake.alive(HOME)) == {c.gate_id, c.box_id}, v)
    r = c.step({"v": 1, "op": "look", "t": 5, "pic": True}, 5)
    ck("%s: and it works" % p, r and r["ok"] and c.end() is True and until(lambda: not fake.alive(HOME)))
got, c, t = begin({"run-box": [{"lines": [F("dead", p="bus")]}, {"lines": [F("dead", p="window")]}, GOOD]})
ck("two are the most, and the last one is named", got == "window" and c.failed == ["bus", "window"]
   and len(fake.calls(HOME, "run-box")) == 2 and c.gone, (got, c.failed))
for name, acts in (("the check does not fit", {"inspect": [{"out": "{}"}]}), ("another protocol", {"run-box": [{"lines": [F("ready", proto=2)], "live": True}]}),
                   ("the guard", {"run-gate": [{"lines": [F("end", why="setup")]}]})):
    got, c, t = begin(acts)
    ck("not tried again: " + name, c.failed == [] and len(fake.calls(HOME, "run-gate")) == 1, (got, c.failed))
got, c, t = begin({"run-box": [{"lines": [F("dead", p="screen")]}], "ps": [{"code": 1}], "rm": [{"code": 1}], "kill": [{"code": 1}]})
ck("the first could not be removed: no second beside it", got == "docker" and len(fake.calls(HOME, "run-box")) == 1, (got, c.failed))
fake.plan(HOME)
fake.forget(HOME)


class StopAtPs(threading.Event):
    """Stop is pressed when the first start is being cleared away. Asked, not
    watched from a thread: on a slow Mac the thread saw it after the second start."""
    def is_set(self):
        if not super().is_set() and fake.calls(HOME, "ps"):
            self.set()
        return super().is_set()

    def wait(self, timeout=None):
        return self.is_set() or super().wait(timeout)


ev = StopAtPs()
got, c, t = begin({"run-box": [{"lines": [F("dead", p="screen")]}, GOOD]}, stop=ev)
ck("Stop between the two tries: no second one", got == "Stopped" and len(fake.calls(HOME, "run-box")) == 1 and c.gone, (got, c.failed))
said = []
fake.forget(HOME)
fake.plan(HOME, {"run-box": [{"lines": [F("dead", p="relay")]}, GOOD]})
c = b.Computer(IMG, SID, OWN, on_line=lambda role, d: said.append((role, d.get("t"), d.get("p"))))
c.start(8)
old = c.round - 1
c._line("gate", {"t": "end", "why": "time"}, old)
c._line("box", {"t": "dead", "p": "screen"}, old)
c._end("box", old)
ck("the page hears of it, and late words of the first try count for nothing", ("box", "stage", "again") in said
   and ("gate", "end", None) not in said and not c.ended and not c.dead, (said, c.ended))
c.end()
got, c, t = begin({"run-box": [{"lines": [F("ready", proto=1, see=False)], "live": True}]})
ck("without accessibility it goes on and says so", got == "" and c.see is False)
got, c, t = begin({"run-box": [{"lines": [0.3, F("ready", proto=1)], "live": True}], "run-gate": [{"lines": [F("up"), 0.1], "code": 0}]})
ck("the guard dies while the sandbox starts", got == "guard" and until(lambda: not fake.alive(HOME)), got)
nets, b.own_networks = b.own_networks, lambda: None
got, c, t = begin()
b.own_networks = nets
ck("networks unknown: nothing starts", got == "guard" and fake.calls(HOME) == [], (got, fake.calls(HOME)))
b.own_networks = lambda: ["9.0.%d.0/24" % i for i in range(b.NETS_MAX + 1)]
got, c, t = begin()
b.own_networks = nets
ck("more networks than the guard can take: nothing starts, none is left out", got == "nets" and fake.calls(HOME) == [], (got, fake.calls(HOME)))
real, b.call = b.call, lambda argv, *a, **k: (1, b"", "", "") if argv[0].endswith("netstat") else real(argv, *a, **k)
ck("no answer about the routes: unknown", b.own_networks() is None)
b.call = real
ev = threading.Event()
threading.Timer(0.6, ev.set).start()
got, c, t = begin({"run-box": [{"lines": [], "live": True}]}, stop=ev)
ck("Stop while it starts", got == "Stopped" and t < 1.5 and c.gone and until(lambda: not fake.alive(HOME)), (got, t))

ev, real = threading.Event(), b.read_cid
b.read_cid = lambda p: (ev.set() if p.endswith("gate.cid") else None, real(p))[1]
got, c, t = begin(stop=ev)
b.read_cid = real
ck("Stop between the two: the second one is never begun", got == "Stopped" and not fake.calls(HOME, "run-box") and c.gone
   and until(lambda: not fake.alive(HOME)), (got, [x["verb"] for x in fake.calls(HOME)]))
ev = threading.Event()
threading.Thread(target=lambda: until(lambda: fake.calls(HOME, "run-box")) and ev.set(), daemon=True).start()
got, c, t = begin({"run-box": [{"create": 0.4}]}, stop=ev)
time.sleep(0.6)
ck("Stop while the engine is still making it: that one is removed too", got == "Stopped" and c.gone and fake.made(HOME) == []
   and fake._get(os.path.join(fake._home(HOME), "state.json"), {}) and not fake.alive(HOME), (got, c.gone, fake.made(HOME)))
got, c, t = begin({"run-box": [{"create": 0.4}]})
ck("without a Stop such a slow engine is fine", got == "" and c.gone, got)

print("== lines a program inside could write")
import contextlib  # noqa: E402
import io  # noqa: E402
log = io.StringIO()
with contextlib.redirect_stderr(log):
    for bad in ([], {}, 5, None, True, ["screen"]):
        c = b.Computer(IMG, SID, OWN)
        for d in ({"t": "stage", "p": bad}, {"t": "dead", "p": bad}, {"t": bad, "p": "screen"}, {"t": "ready", "proto": bad, "see": bad}):
            c._line("box", d)
        c._line("gate", {"t": bad})
    h = b.Tether(sh('echo "{\\"a\\":1}"; echo "{\\"a\\":2}"; cat >/dev/null'), lambda d: got.append(d) or 1 / 0, lambda: got.append("end"))
    got = []
    until(lambda: len(got) >= 2)
    h.cut()
    until(lambda: "end" in got)
ck("an odd line does not end the reading, and the log gets one word", got == [{"a": 1}, {"a": 2}, "end"] and log.getvalue()
   == "[sandbox] line: ZeroDivisionError\n" * 2, (got, log.getvalue()))

print("== steps that go wrong")
got, c, t = begin(end=False)


def step(act, limit=2, more=None):
    fake.plan(HOME, dict({"exec": [act]}, **(more or {})))
    try:
        r = c.step({"v": 1, "op": "look", "t": 1, "pic": False}, limit)
        return "none" if r is None else r["err"] or "ok"
    except (b.Trouble, b.Stopped) as e:
        return str(e) or type(e).__name__


for name, act, want in (("garbage", {"out": "\x00\xffhello"}, "none"), ("another shape", {"out": '{"v":1}'}, "none"),
                        ("a flood", {"flood": 7 << 20}, "none"), ("a hang", {"hang": 30}, "docker"),
                        ("a crash", {"code": 1, "err": "Traceback"}, "none"), ("nothing", {"out": ""}, "none"),
                        ("busy inside", {"out": '{"v":1,"ok":false,"err":"not_ready"}'}, "not_ready"),
                        ("no memory", {"code": 126, "err": "OCI runtime exec failed: exec failed: Cannot allocate memory"}, "room"),
                        ("no threads", {"code": 1, "err": "sh: Resource temporarily unavailable"}, "room")):
    got, t = T(lambda: step(act))
    ck("%s: %s" % (name, want), got == want and t < 3.5, (got, t))
ck("no_room needs the code and the words", b.no_room(126, "OCI runtime exec failed: x") and not b.no_room(0, "OCI runtime exec failed")
   and not b.no_room(1, "no such file"))
c.box.cut()
until(lambda: "box" in c.ended)
ck("the container is gone: that is the reason", step({"code": 1, "err": "No such container"}) == "part")
os.environ["HERMES_SBX_SOCK"] = off
ck("OrbStack is gone: that is the reason", step({"code": 1, "err": "Cannot connect"}) == "engine")
os.environ["HERMES_SBX_SOCK"] = ENGINE.path
c.end()

# ------------------------------------------------------------------ only ours
print("== only what is ours is removed")
got, c, t = begin(end=False)
ids = fake.alive(HOME)
run = fake.calls(HOME, "run-gate")[0]["argv"]
good = fake.inspected(ids[0], run[run.index("run"):])
stranger = "f" * 64


def variant(**k):
    d = json.loads(json.dumps(good))
    d["Name"] = k.get("name", d["Name"])
    d["Config"]["Labels"].update(k.get("labels", {}))
    return json.dumps(d)


for name, raw in (("another name", variant(name="/postgres")), ("another dashboard's", variant(labels={b.LABEL_DATA: "b" * 12})),
                  ("without our mark", variant(labels={b.LABEL: "0"})), ("nothing readable", "{")):
    fake.forget(HOME)
    fake.plan(HOME, {"ps": [{"out": stranger + "\n"}], "inspect": [{"out": raw}]})
    b.sweep(OWN, pause=0)
    ck("the sweep leaves it alone: " + name, not fake.calls(HOME, "rm") and not fake.calls(HOME, "kill"), fake.calls(HOME))
fake.forget(HOME)
fake.plan(HOME, {"ps": [{"out": stranger + "\n"}, {"out": ""}], "inspect": [{"out": variant()}]})
ck("name and labels both fit: removed", b.sweep(OWN, pause=0) == 0 and [fake.rest_of(x["argv"]) for x in fake.calls(HOME, "rm")]
   == [["rm", "-f", "-v", stranger]])
fake.plan(HOME, {"ps": [{"out": stranger + "\n"}], "inspect": [{"out": variant()}]})
ck("one that will not go is counted", b.sweep(OWN, pause=0) == 1)
fake.plan(HOME, {"ps": [{"out": "hello\n; rm -rf /\n%s\n" % ("A" * 64)}]})
ck("words that are no IDs are ignored", b.sweep(OWN, pause=0) == 0)
fake.plan(HOME, {"ps": [{"code": 1, "err": "x"}]})
ck("an unclear answer is not 'gone'", b.sweep(OWN, pause=0) is None)
fake.plan(HOME)
c.end()
# a forged ID file must not end somebody else's container
got, c, t = begin({"inspect": [{"out": variant(name="/postgres")}]}, end=False)
fake.forget(HOME)
with open(b.RUN_DIR + "/gate.cid", "w") as f:
    f.write(stranger)
c.gate_id = c.box_id = None
c.end()
ck("a forged ID file kills nobody", not any(stranger in x["argv"] for v in ("kill", "rm") for x in fake.calls(HOME, v)), fake.calls(HOME))
fake.plan(HOME)
got, c, t = begin({"kill": [{"hang": 60}]}, end=False)
r, t = T(c.end)
ck("docker hangs at the end: it says so, soon", r is False and t < 9 and until(lambda: not fake.alive(HOME)), (r, t))

# ------------------------------------------------------------------ setup and the command line
print("== setup.json and the command line")
rec, size, start = "b" * 64, 5, 3.21


def cli(*a):
    p = subprocess.run([sys.executable, os.path.join(REPO, "dashboard", "sandbox_box.py")] + list(a), capture_output=True, text=True,
                       timeout=60)
    return p.returncode, p.stdout, p.stderr


ck("nothing set up", b.read_setup() is None and cli("setup-image")[:2] == (1, ""))
ck("write-setup", cli("write-setup", IMG, rec, str(size), str(start))[0] == 0)
s = b.read_setup()
ck("read back", s and (s["image"], s["recipe"], s["bytes"], s["start_s"], s["proto"]) == (IMG, rec, 5, 3.2, 1), s)
ck("private files", os.stat(b.SETUP_FILE).st_mode & 0o777 == 0o600 and os.stat(b.SBX_DIR).st_mode & 0o777 == 0o700)
ck("setup-image", cli("setup-image")[:2] == (0, IMG + "\n"))
ck("nonsense is refused", cli("write-setup", "hermes-sandbox:1", rec, "5", "1")[0] == 1 and cli("write-setup", IMG, "x", "5", "1")[0] == 1
   and b.read_setup() == s)
with open(b.SETUP_FILE) as f:
    whole = json.load(f)
for k, v in (("image", "hermes-sandbox:1"), ("image", IMG + "\n"), ("recipe", 5), ("built_at", True), ("built_at", "x"), ("bytes", -1),
             ("start_s", None), ("v", 2), ("proto", "1"), ("proto", True), ("image", ["x"])):
    with open(os.path.join(HOME, "s.json"), "w") as f:
        json.dump(dict(whole, **{k: v}), f)
    ck("a changed file is no setup: %s = %r" % (k, v), b.read_setup(os.path.join(HOME, "s.json")) is None)
with open(os.path.join(HOME, "s.json"), "w") as f:
    json.dump(dict(whole, proto=2, extra="x"), f)
ck("another protocol is read, as another protocol", b.read_setup(os.path.join(HOME, "s.json"))["proto"] == 2
   and "extra" not in b.read_setup(os.path.join(HOME, "s.json")))
rc, out, _ = cli("selftest", IMG)
last = json.loads(out.strip().split("\n")[-1])
ck("selftest", rc == 0 and last["ok"] is True and last["start_s"] >= 0 and "FAILED" not in out, out)
fake.plan(HOME, {"exec": [{"reply": {"out": "0 0 755", "code": 0}}]})
rc, out, _ = cli("selftest", IMG)
ck("selftest says what is wrong", rc == 1 and "FAILED the shared folder belongs to the guard" in out
   and "FAILED the guard refuses 127.0.0.1" in out and "FAILED the browser goes through the guard" in out and json.loads(out.strip().split("\n")[-1])["ok"] is False, out)
ck("and leaves nothing behind", until(lambda: not fake.alive(HOME)) and sorted(os.listdir(b.SBX_DIR)) == ["run", "setup.json"],
   os.listdir(b.SBX_DIR))
fake.plan(HOME, {"ps": [{"out": stranger + "\n"}, {"out": ""}], "inspect": [{"out": variant()}]})
ck("containers", cli("containers")[:2] == (0, stranger + "\n"))
fake.plan(HOME, {"ps": [{"out": stranger + "\n"}, {"out": ""}], "inspect": [{"out": variant()}]})
ck("remove-containers", cli("remove-containers")[0] == 0)
ck("base, ping", cli("base")[1].split("\n")[1:3] == ["--host", "unix://" + ENGINE.path] and cli("ping")[0] == 0)
d = os.path.join(HOME, "recipe")
os.makedirs(d + "/app/__pycache__")
for n, x in (("Dockerfile", "a"), ("app/gate.py", "b"), (".DS_Store", "c"), ("app/__pycache__/x.pyc", "d")):
    with open(os.path.join(d, n), "w") as f:
        f.write(x)
h1 = cli("recipe", d)[1].strip()
os.remove(d + "/.DS_Store")
ck("the recipe's number ignores what is not the recipe", len(h1) == 64 and b.recipe_hash(d) == h1)
os.rename(d + "/app/gate.py", d + "/app/gate2.py")
ck("a renamed file changes it", b.recipe_hash(d) != h1)
ck("an empty folder is no recipe", cli("recipe", HOME + "/run-none")[0] == 1)
fake.forget(HOME)
os.environ["HERMES_SBX_SOCK"] = off
ck("engine off: every word fails or stays quiet, docker is not started once",
   [cli(*x)[0] for x in (("ping",), ("selftest", IMG), ("containers",), ("remove-containers",))] == [1, 1, 1, 1]
   and fake.calls(HOME) == [], fake.calls(HOME))
ck("an unknown word", cli("prune")[0] == 1)

ENGINE.stop()
print("TESTS %d passed %d failed" % tuple(N))
sys.exit(1 if N[1] else 0)
