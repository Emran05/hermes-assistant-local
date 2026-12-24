#!/usr/bin/env python3
"""Sandbox computer: start.py (the first program inside) and chromium.sh.

The REAL start.py runs as its own process. A small driver changes only its
paths, ports and time limits. The programs it starts (Xvfb, dbus-daemon, xprop,
matchbox, dbus-send, Chromium, NVIDIA's controllers) are pretend ones in a
scratch folder: each writes down how it was started, and a file in plan/ makes
it fail. relay.py is the real one with another port, and openssl is the real
one, so the certificate really has to be accepted.

chromium.sh is the real script with its three paths changed.

No container, no Docker, no real browser.

Every pretend program looks once a second whether this suite is still there and
ends when it is not. So nothing stays behind even when the suite is killed hard,
where no `finally` runs; the last section does that and looks. A program that
start.py itself leaves behind is still found: that check comes much sooner.

    t_sbx_start.py --hold    (for that section) one good run, then wait"""
import json
import os
import re
import shutil
import signal
import socket
import ssl
import stat
import subprocess
import sys
import tempfile
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get("HERMES_REPO") or os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
APP = os.path.join(REPO, "tools", "sandbox", "app")
OK = BAD = 0


def ck(label, cond, extra=""):
    global OK, BAD
    if cond:
        OK += 1
    else:
        BAD += 1
        print("  FAIL %s  %s" % (label, str(extra)[:500]))


def living(folder):
    """[(name, pid)] of every program on this Mac whose command line names a
    file in `folder`. All of ours do, and nobody else's: the folder is new."""
    out = subprocess.run(["ps", "-axww", "-o", "pid=,command="], capture_output=True, text=True).stdout
    found = []
    for ln in out.splitlines():
        pid, _, cmd = ln.strip().partition(" ")
        if folder in cmd and int(pid) != os.getpid():
            found.append((os.path.basename(cmd.split(folder, 1)[1].split()[0]), int(pid)))
    return found


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


ROOT = tempfile.mkdtemp(prefix="ss")
SLEEPERS = []                               # stand for a living Chromium in section E
LEFT = []                                   # what a run left behind: must stay empty

# ---------------------------------------------------------------- the pretend programs
FAKE = r'''#!%(py)s
import http.server, json, os, socket, ssl, sys, threading, time
W = %(w)r
socket.getfqdn = lambda name="": "x"      # http.server asks for it: half a minute on some Macs
def with_the_suite():
    while True:
        time.sleep(1)
        try: os.kill(%(suite)d, 0)
        except OSError: os._exit(9)
threading.Thread(target=with_the_suite, daemon=True).start()
name = os.path.basename(sys.argv[0])
def plan(x): return os.path.exists(W + "/plan/" + x)
def mark(x): open(W + "/up/" + x, "w").close()
def up(x): return os.path.exists(W + "/up/" + x)
def note(**k):
    k.update(name=name, argv=sys.argv[1:], cwd=os.getcwd(), pid=os.getpid(), env=dict(os.environ))
    with open(W + "/started", "a") as f: f.write(json.dumps(k) + "\n")
def stay():
    while True: time.sleep(60)
def open_port(p):
    try: socket.create_connection(("127.0.0.1", p), timeout=1).close(); return True
    except OSError: return False
if name == "xprop":
    if not up("screen"): sys.exit(1)
    if "_NET_SUPPORTING_WM_CHECK" in sys.argv:
        print("_NET_SUPPORTING_WM_CHECK(WINDOW): window id # 0x200001" if up("window") else "_NET_SUPPORTING_WM_CHECK:  not found.")
    sys.exit(0)
if plan("die-" + name): print("cannot start: secret-ish words \x1b[31m"); sys.exit(3)
if plan("silent-" + name): note(); stay()
if name == "Xvfb": note(); time.sleep(.2); mark("screen"); stay()
if name == "dbus-daemon":
    note(); open([a for a in sys.argv if a.startswith("--address=")][0].split("path=")[1], "w").close(); stay()
if name == "matchbox-window-manager": note(screen=up("screen")); time.sleep(.2); mark("window"); stay()
if name == "dbus-send": note(window=up("window")); sys.exit(1 if plan("no-a11y") else 0)

class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def out(self, d, st=200):
        b = json.dumps(d).encode(); self.send_response(st); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
def tabs(): return json.load(open(W + "/tabs"))
if name == "chromium.sh":
    note(relay=open_port(%(relay)d), window=up("window"))
    json.dump([{"id": "AAAA1111", "type": "page", "url": "about:blank", "title": ""}], open(W + "/tabs", "w"))
    class C(H):
        def do_GET(self):
            with open(W + "/asked", "a") as f: f.write(self.path + "\n")
            if self.path == "/json/version": self.out({"Browser": "x"})
            elif self.path == "/json/list": self.out(tabs())
            elif self.path.startswith("/json/activate/"): self.out({})
            else: self.out({}, 404)
    time.sleep(.3); http.server.ThreadingHTTPServer(("127.0.0.1", %(cdp)d), C).serve_forever()
which = name.split("_")[0]
port = {"computer": %(p0)d, "browser": %(p1)d, "terminal": %(p2)d}[which]
e = os.environ
token = open(e["NOCA_SERVICE_AUTH_TOKEN_FILE"]).read().strip()
note(chromium=open_port(%(cdp)d), window=up("window"), token=token)
class S(H):
    def good(self):
        if self.headers.get("Authorization") == "Bearer " + token: return True
        self.out({"detail": "invalid"}, 403)
    def do_GET(self):
        if not self.good(): return
        if which != "computer": self.out({"status": "healthy"} if self.path == "/health" else {}, 200 if self.path == "/health" else 404); return
        bad = plan("no-semantic")
        parts = [{"name": "desktop_identity", "status": "ready"}, {"name": "input_backend", "status": "unavailable" if plan("no-input") else "ready"},
                 {"name": "physical_input", "status": "degraded"}, {"name": "semantic_worker", "status": "unavailable" if bad else "ready"}]
        ready = not bad and not plan("no-input")
        self.out({"ok": True, "data": {"ready": ready, "components": parts}}, 200 if ready else 503)
    def do_POST(self):
        b = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if not self.good(): return
        with open(W + "/posts", "a") as f: f.write(json.dumps([which, self.path, b]) + "\n")
        if self.path == "/session/initiate": self.out({"session_id": "177"})
        elif self.path == "/state/get_current_state":
            t = tabs()
            if not plan("same-tab"): t.insert(0, {"id": "BBBB2222", "type": "page", "url": "about:blank", "title": ""})
            json.dump(t, open(W + "/tabs", "w")); self.out({"result": {}})
        elif self.path == "/navigation/switch_tab": self.out({"result": {}}, 500 if plan("no-switch") else 200)
        else: self.out({}, 404)
s = http.server.ThreadingHTTPServer(("127.0.0.1", port), S)
c = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); c.load_cert_chain(e["NOCA_SERVICE_TLS_CERT_FILE"], e["NOCA_SERVICE_TLS_KEY_FILE"])
s.socket = c.wrap_socket(s.socket, server_side=True)
s.serve_forever()
'''

DRIVER = r'''
import sys
sys.dont_write_bytecode = True
sys.path.insert(0, %(app)r)
import client as C, start as S
W = %(w)r
C.RUN = S.RUN = W + "/run"
C.HOME = S.HOME = W + "/home"
S.TMP = W + "/tmp"
S.APP, S.NOCA = W + "/app", W + "/noca"
S.PATH = W + "/bin:/usr/bin:/bin"
S.BUS = "unix:path=" + W + "/run/bus"
S.RELAY = %(relay)d
C.CDP, C.COMPUTER, C.BROWSER, C.TERMINAL = %(cdp)d, %(p0)d, %(p1)d, %(p2)d
S.START_S, S.SEE_S, S.HARD_S = %(start)r, %(see)r, %(hard)r
if %(slow)r:                            # a long moment between "begun" and "noted"
    real = S.subprocess.Popen
    def slow(argv, *a, **k):
        p = real(argv, *a, **k)
        if argv[0] == "Xvfb":
            open(W + "/begun", "w").close()
            S.time.sleep(0.7)
        return p
    S.subprocess.Popen = slow
S.main()
'''


class Run:
    count = 0

    def __init__(self, plan=(), start=40, see=1.0, hard=1320):
        Run.count += 1
        self.w = w = os.path.join(ROOT, "w%d" % Run.count)
        for d in ("bin", "app", "noca", "run", "tmp", "home", "plan", "up"):
            os.makedirs(os.path.join(w, d))
        ports = dict(zip(("relay", "cdp", "p0", "p1", "p2"), (free_port() for _ in range(5))))
        fake = FAKE % dict(ports, py=sys.executable, w=w, suite=os.getpid())
        for where, names in (("bin", ("Xvfb", "xprop", "dbus-daemon", "matchbox-window-manager", "dbus-send")),
                             ("app", ("chromium.sh",)),
                             ("noca", ("computer_controller", "browser_controller", "terminal_controller"))):
            for n in names:
                p = os.path.join(w, where, n)
                with open(p, "w") as f:
                    f.write(fake)
                os.chmod(p, 0o755)
        with open(os.path.join(APP, "relay.py")) as f:
            real = f.read()
        assert real.count("3128") == 2, "relay.py changed: look at this test"
        with open(os.path.join(w, "app", "relay.py"), "w") as f:
            f.write("import sys; sys.exit(3)" if "die-relay" in plan else
                    fake.split("name = ", 1)[0] + real.replace("3128", str(ports["relay"])))
        for x in plan:
            open(os.path.join(w, "plan", x), "w").close()
        d = os.path.join(w, "driver.py")
        with open(d, "w") as f:
            f.write(DRIVER % dict(ports, app=APP, w=w, start=start, see=see, hard=hard, slow="slow-launch" in plan))
        env = dict(os.environ, http_proxy="http://192.0.2.1:1", HTTPS_PROXY="http://192.0.2.1:1", SECRET_OF_THE_MAC="x")
        self.p = subprocess.Popen([sys.executable, d], env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  stderr=subprocess.PIPE)
        self.lines, self.raw, self.err, self.t0 = [], [], b"", time.monotonic()
        self.a = threading.Thread(target=self._read, daemon=True)
        self.b = threading.Thread(target=self._errs, daemon=True)
        self.a.start()
        self.b.start()

    def _read(self):
        for b in self.p.stdout:
            self.raw.append(b)
            self.lines.append(json.loads(b))

    def _errs(self):
        self.err = self.p.stderr.read()

    def until(self, test, limit=40):
        end = time.monotonic() + limit
        while time.monotonic() < end:
            if any(test(x) for x in list(self.lines)):
                return True
            if self.p.poll() is not None:
                self.a.join(3)
                return any(test(x) for x in self.lines)
            time.sleep(0.05)
        return False

    def gone(self, limit=8):
        try:
            self.p.wait(limit)
        except subprocess.TimeoutExpired:
            return False
        self.a.join(3)
        self.b.join(3)
        return True

    def started(self):
        try:
            with open(self.w + "/started") as f:
                return [json.loads(x) for x in f]
        except OSError:
            return []

    def left(self):
        """[(name, pid)] of the programs of this run that still live, whether
        or not they came far enough to write themselves down."""
        return living(self.w + "/")

    def alive(self):
        return [n for n, _ in self.left()]

    def read(self, name):
        with open(os.path.join(self.w, name)) as f:
            return f.read()

    def close(self):
        """Its input ends, so it ends its parts itself. What is left after that
        is a fault, and it is ended here: no run leaves a program behind."""
        try:
            self.p.stdin.close()
        except OSError:
            pass
        try:
            self.p.wait(4)
        except subprocess.TimeoutExpired:
            LEFT.append((os.path.basename(self.w), "start.py"))
            self.p.kill()
            self.p.wait()
        time.sleep(0.1)
        for n, pid in self.left():
            LEFT.append((os.path.basename(self.w), n))
            try:
                os.kill(pid, signal.SIGKILL)
            except OSError:
                pass
        for f in (self.p.stdin, self.p.stdout, self.p.stderr):
            try:
                f.close()
            except OSError:
                pass


def mode(p):
    return stat.S_IMODE(os.stat(p).st_mode)


ready = lambda x: x.get("t") == "ready"                          # noqa: E731

if sys.argv[1:] == ["--hold"]:
    R = Run()
    print(json.dumps({"ready": R.until(ready), "root": ROOT}), flush=True)
    time.sleep(120)
    R.close()
    sys.exit(1)

try:
    # ------------------------------------------------------------ A. a good start
    print("A. order, lines, folders, environment")
    R = Run()
    try:
        ck("it gets ready", R.until(ready), (R.lines, R.err[-600:]))
        ck("exactly these lines, in this order", R.lines == [
            {"t": "stage", "p": "screen"}, {"t": "stage", "p": "browser"}, {"t": "stage", "p": "controls"},
            {"t": "ready", "proto": 1, "see": True}], R.lines)
        S = R.started()
        by = {s["name"]: s for s in S}
        ck("the order of the parts", [s["name"] for s in S][:5] == [
            "Xvfb", "dbus-daemon", "matchbox-window-manager", "dbus-send", "chromium.sh"]
            and {s["name"] for s in S[5:]} == {"computer_controller", "browser_controller", "terminal_controller"},
            [s["name"] for s in S])
        ck("each part once", len(S) == 8 and len(by) == 8)
        ck("screen arguments", by["Xvfb"]["argv"] == [":99", "-screen", "0", "1024x768x24", "-nolisten", "tcp", "-noreset"], by["Xvfb"]["argv"])
        ck("bus arguments", by["dbus-daemon"]["argv"] == ["--session", "--nofork", "--address=unix:path=" + R.w + "/run/bus"])
        ck("window manager after the screen, without a title bar",
           by["matchbox-window-manager"]["argv"] == ["-use_titlebar", "no"] and by["matchbox-window-manager"]["screen"])
        a = by["dbus-send"]["argv"]
        ck("accessibility is switched on through the bus", a[:2] == ["--session", "--print-reply"] and a[-6:] == [
            "--dest=org.a11y.Bus", "/org/a11y/bus", "org.freedesktop.DBus.Properties.Set", "string:org.a11y.Status",
            "string:IsEnabled", "variant:boolean:true"], a)
        ck("Chromium after relay and window manager", by["chromium.sh"]["relay"] and by["chromium.sh"]["window"])
        ck("Chromium opens an empty page", by["chromium.sh"]["argv"] == ["about:blank"])
        C3 = [by[n + "_controller"] for n in ("computer", "browser", "terminal")]
        ck("the controllers after the window manager and Chromium", all(s["chromium"] and s["window"] for s in C3))
        ck("the controllers get no argument", all(s["argv"] == [] for s in C3))
        for s in S:
            names = {k.lower() for k in s["env"]}
            ck("%s: no proxy variable, nothing of the caller's environment" % s["name"],
               not any(k.endswith("_proxy") for k in names) and "secret_of_the_mac" not in names and "pythonpath" not in names,
               sorted(names))
        for n, s in zip(("computer", "browser", "terminal"), C3):
            e, mine = s["env"], R.w + "/tmp/" + n
            ck(n + ": its own folders", e["TMPDIR"] == mine + "/tmp" and os.path.realpath(s["cwd"]) == os.path.realpath(mine + "/work"), s["cwd"])
            ck(n + ": TLS files, private docs", e["NOCA_SERVICE_TLS_CERT_FILE"] == R.w + "/run/cert"
               and e["NOCA_SERVICE_TLS_KEY_FILE"] == R.w + "/run/key" and e["NOCA_SERVICE_AUTH_PUBLIC_DOCS"] == "false")
            ck(n + ": screen, bus and runtime folder", e["DISPLAY"] == ":99" and e["XDG_SESSION_TYPE"] == "x11"
               and e["DBUS_SESSION_BUS_ADDRESS"].endswith("/run/bus") and mode(e["XDG_RUNTIME_DIR"]) == 0o700)
        e = C3[0]["env"]
        ck("computer: only on loopback, states live five minutes", e["COMPUTER_INTERACTION_HOST"] == "127.0.0.1"
           and e["VISUAL_STATE_TTL_MS"] == e["SEMANTIC_STATE_TTL_MS"] == e["NATIVE_LOOK_TTL_MS"] == "300000")
        ck("quiet logs: typed text never lands there", e["COMPUTER_INTERACTION_LOG_LEVEL"] == "WARNING"
           and C3[1]["env"]["BROWSER_USE_LOG_LEVEL"] == "WARNING" and C3[2]["env"]["TERMINAL_USE_LOG_LEVEL"] == "WARNING")
        e = C3[1]["env"]
        ck("browser: our Chromium, our launcher", re.fullmatch(r"http://127\.0\.0\.1:\d+", e["BROWSER_CDP_URL"])
           and e["BROWSER_CDP_LAUNCHER"] == R.w + "/app/chromium.sh")
        ck("browser: no telemetry", e["ANONYMIZED_TELEMETRY"] == e["BROWSER_USE_CLOUD_SYNC"] == e["BROWSER_USE_VERSION_CHECK"] == "false")
        ck("browser: writes only in RAM folders", all(e[k].startswith((R.w + "/tmp/", R.w + "/home/")) for k in (
            "NOCA_LOG_DIR", "BROWSER_DOWNLOADS_PATH", "BROWSER_USER_DATA_DIR", "NOCA_BROWSER_ROOT", "BROWSER_USE_CONFIG_DIR")))
        ck("the computer service has a token of its own", C3[1]["token"] == C3[2]["token"] != C3[0]["token"]
           and all(len(s["token"]) >= 40 and "\t" not in s["token"] for s in C3))
        ck("tokens, key and session are for this user only", all(mode(R.w + "/run/" + f) == 0o600 for f in (
            "token", "token-computer", "key", "session", "tab", "see")))
        ck("no token in an argument or in a line", not any(t["token"] in json.dumps([s["argv"] for s in S]) + str(R.raw) for t in C3))
        ck("the certificate is good for one session", ssl.create_default_context(cafile=R.w + "/run/cert") is not None)
        ck("/tmp/.X11-unix is open to all, as X wants it", mode(R.w + "/tmp/.X11-unix") == 0o1777)
        ck("the session's number", R.read("run/session") == "177" and R.read("run/see") == "1")
        t = json.loads(R.read("run/tab"))
        ck("the service's own tab is remembered, not the first empty one", t["tab"] == "BBBB2222" and set(t["seen"]) == {"AAAA1111", "BBBB2222"}
           and t["back"] == [], t)
        ck("and it is in front", "/json/activate/BBBB2222\n" in R.read("asked"))
        posts = [json.loads(x) for x in R.read("posts").splitlines()]
        ck("one session, one look, one switch with the whole id", posts == [
            ["browser", "/session/initiate", {}], ["browser", "/state/get_current_state", {"session_id": "177"}],
            ["browser", "/navigation/switch_tab", {"target_id": "BBBB2222", "session_id": "177"}]], posts)
        ck("all lines are short", all(len(b) <= 4096 for b in R.raw))
        time.sleep(0.6)
        ck("it only watches now", len(R.lines) == 4 and R.p.poll() is None)

        # -------------------------------------------------------- the life line
        t = time.monotonic()
        R.p.stdin.close()
        ck("its input ends: it ends at once", R.gone(3) and time.monotonic() - t < 2 and R.p.returncode == 0, R.p.returncode)
        ck("and says why", R.lines[-1] == {"t": "end", "why": "input"}, R.lines[-1])
        time.sleep(0.2)
        ck("and nothing it started lives on", R.alive() == [], R.alive())
    finally:
        R.close()

    # ------------------------------------------------------------ B. after ready
    print("B. a part ends later, the clock")
    R = Run(hard=1320)
    try:
        ck("ready again", R.until(ready), (R.lines, R.err[-300:]))
        pid = {s["name"]: s["pid"] for s in R.started()}
        os.kill(pid["chromium.sh"], signal.SIGKILL)
        ck("Chromium ends: one line", R.until(lambda x: x == {"t": "dead", "p": "browser"}, 5), R.lines)
        time.sleep(0.8)
        ck("one line only, and the session goes on", sum(x.get("p") == "browser" and x["t"] == "dead" for x in R.lines) == 1
           and R.p.poll() is None)
        os.kill(pid["terminal_controller"], signal.SIGKILL)
        ck("a controller ends: that ends everything", R.gone(5) and R.lines[-1] == {"t": "dead", "p": "controls"} and R.p.returncode == 1,
           (R.lines, R.p.returncode))
        time.sleep(0.2)
        ck("nothing lives on (controller)", R.alive() == [], R.alive())
    finally:
        R.close()
    for name, part in (("Xvfb", "screen"), ("matchbox-window-manager", "window"), ("dbus-daemon", "bus")):
        R = Run()
        try:
            ck("ready (%s)" % part, R.until(ready), (R.lines, R.err[-300:]))
            os.kill({s["name"]: s["pid"] for s in R.started()}[name], signal.SIGKILL)
            ck("%s ends: that ends everything" % part, R.gone(5) and R.lines[-1] == {"t": "dead", "p": part}, R.lines)
        finally:
            R.close()
    R = Run(hard=6)
    try:
        ck("after its last second it ends by itself", R.until(lambda x: x == {"t": "end", "why": "time"}, 40) and R.gone(3), (R.lines, R.err[-300:]))
        ck("and took at least that long", time.monotonic() - R.t0 >= 6)
    finally:
        R.close()

    # ------------------------------------------------------------ C. bad starts
    print("C. a part does not start")
    for plan, part, last in (("die-Xvfb", "screen", "screen"), ("die-dbus-daemon", "bus", "screen"),
                             ("die-matchbox-window-manager", "window", "screen"), ("die-relay", "relay", "screen"),
                             ("die-chromium.sh", "browser", "browser"), ("die-computer_controller", "controls", "controls"),
                             ("die-terminal_controller", "controls", "controls"), ("no-switch", "controls", "controls")):
        R = Run(plan=[plan], start=20)
        try:
            ck("%s: ends" % plan, R.gone(30) and R.p.returncode == 1, (R.lines, R.err[-300:]))
            ck("%s: the last line names the part" % plan, R.lines[-1] == {"t": "dead", "p": part}, R.lines)
            ck("%s: never ready, nothing after it was begun" % plan, not any(map(ready, R.lines))
               and [x["p"] for x in R.lines if x["t"] == "stage"][-1] == last, R.lines)
            if plan == "die-Xvfb":
                ck("what it said goes to stderr, without control characters", b"screen: cannot start" in R.err and b"\x1b" not in R.err
                   and b"cannot start" not in b"".join(R.raw), R.err)
            time.sleep(0.1)
            ck("%s: nothing lives on" % plan, R.alive() == [], R.alive())
        finally:
            R.close()
    R = Run(plan=["silent-Xvfb"], start=2)
    try:
        ck("a part that never answers: the start time ends it", R.gone(10) and R.lines[-1] == {"t": "dead", "p": "screen"}, R.lines)
    finally:
        R.close()
    R = Run(plan=["silent-Xvfb"], start=60)
    try:
        ck("the first stage is said at once", R.until(lambda x: x.get("p") == "screen", 10))
        t = time.monotonic()
        R.p.stdin.close()
        ck("Stop during the start works at once too", R.gone(3) and time.monotonic() - t < 2 and R.lines[-1] == {"t": "end", "why": "input"}, R.lines)
    finally:
        R.close()

    # the first line is out before the first program is noted: an end just there
    # must still take that program with it
    R = Run(plan=["silent-Xvfb", "slow-launch"], start=60)
    try:
        end = time.monotonic() + 10
        while not os.path.exists(R.w + "/begun") and time.monotonic() < end:
            time.sleep(0.01)
        R.p.stdin.close()
        ck("Stop while a program is being begun: over soon", R.gone(4) and R.lines[-1] == {"t": "end", "why": "input"}, R.lines)
        time.sleep(0.2)
        ck("and that program does not stay behind", R.alive() == [], R.alive())
    finally:
        R.close()

    # ------------------------------------------------------------ D. accessibility
    print("D. without accessibility")
    R = Run(plan=["no-semantic"], see=1.0)
    try:
        ck("only accessibility is missing: ready, see false", R.until(ready) and R.lines[-1] == {"t": "ready", "proto": 1, "see": False}, (R.lines, R.err[-300:]))
        ck("client.py knows it", R.read("run/see") == "0")
    finally:
        R.close()
    R = Run(plan=["no-semantic", "no-a11y"], see=30.0)
    try:
        ck("the switch failed too: no waiting for it", R.until(ready, 20) and R.lines[-1]["see"] is False and time.monotonic() - R.t0 < 20, R.lines)
    finally:
        R.close()
    R = Run(plan=["no-semantic", "no-input"], start=8)
    try:
        ck("anything else missing is not ready", R.gone(20) and R.lines[-1] == {"t": "dead", "p": "controls"}, R.lines)
    finally:
        R.close()
    R = Run(plan=["same-tab"])
    try:
        ck("the service takes the tab that is there", R.until(ready) and json.loads(R.read("run/tab"))["tab"] == "AAAA1111", R.lines)
    finally:
        R.close()

    ck("no run left a program behind, the relay neither", not LEFT, LEFT)

    # ------------------------------------------------------------ E. chromium.sh
    print("E. chromium.sh")
    with open(os.path.join(APP, "chromium.sh")) as f:
        SH = f.read()
    CODE = "\n".join(ln for ln in SH.splitlines() if not ln.startswith("#"))
    ck("bash reads it", subprocess.run(["/bin/bash", "-n", os.path.join(APP, "chromium.sh")]).returncode == 0)
    ck("it may be executed", os.access(os.path.join(APP, "chromium.sh"), os.X_OK))
    ck("a busy one gets 15 seconds", SH.count("SECONDS + 15") == 1)
    for word in ("--no-sandbox", "--remote-debugging-port=\"$PORT\"", "--disable-quic", "--user-data-dir=\"$P\"",
                 "--host-resolver-rules=\"MAP * ~NOTFOUND , EXCLUDE 127.0.0.1\"", "--force-renderer-accessibility=complete",
                 "--window-size=1024,768", "--renderer-process-limit=4"):
        ck("switch " + word, CODE.count(word) == 1)
    ck("no door for foreign origins, no proxy switch, no foreign address",
       not any(x in CODE for x in ("remote-allow-origins", "--proxy", "remote-debugging-address")))

    class Answering:
        """The debug port: silent for `wait` seconds, then it answers."""

        def __init__(self, port, wait=0.0):
            self.s = socket.create_server(("127.0.0.1", port))
            self.at, self.stop = time.monotonic() + wait, False
            threading.Thread(target=self.go, daemon=True).start()

        def go(self):
            keep = []
            while not self.stop:
                try:
                    c, _ = self.s.accept()
                except OSError:
                    return
                if time.monotonic() < self.at:
                    keep.append(c)                       # takes the call, says nothing
                    continue
                try:
                    c.recv(4096)
                    c.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}")
                    c.close()
                except OSError:
                    pass

        def close(self):
            self.stop = True
            self.s.close()

    def launcher(lock=None, port=None, args=("about:blank",), patience=15):
        """-> (exit code, starts of the pretend Chromium, seconds, profile folder)"""
        Run.count += 1
        w = os.path.join(ROOT, "c%d" % Run.count)
        os.makedirs(w + "/chromium")
        for n in ("SingletonCookie", "SingletonSocket", "Preferences"):
            open(w + "/chromium/" + n, "w").close()
        if lock is not None:
            os.symlink(lock, w + "/chromium/SingletonLock")
        with open(w + "/fake", "w") as f:
            f.write('#!/bin/bash\nprintf "%%s\\n" "$@" > "%s/args"\necho x >> "%s/starts"\nls "%s/chromium" > "%s/left"\n' % (w, w, w, w))
        os.chmod(w + "/fake", 0o755)
        s = SH
        for a, b in (("P=/home/sbx/chromium", "P=" + w + "/chromium"), ("PORT=35427", "PORT=%d" % (port or free_port())),
                     ("exec /usr/lib/chromium/chromium ", "exec %s/fake " % w), ("SECONDS + 15", "SECONDS + %d" % patience)):
            assert s.count(a) == 1, a
            s = s.replace(a, b)
        with open(w + "/c.sh", "w") as f:
            f.write(s)
        t = time.monotonic()
        r = subprocess.run(["/bin/bash", w + "/c.sh", *args], capture_output=True, timeout=40,
                           env={"PATH": "/usr/bin:/bin", "http_proxy": "http://127.0.0.1:9"})
        n = len(open(w + "/starts").readlines()) if os.path.exists(w + "/starts") else 0
        return r.returncode, n, time.monotonic() - t, w

    rc, n, _, w = launcher()
    ck("nothing lives: one start", rc == 0 and n == 1, (rc, n))
    args = open(w + "/args").read().splitlines()
    ck("the switches arrive in one piece, the page last", "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1" in args and args[-1] == "about:blank"
       and "--user-data-dir=%s/chromium" % w in args, args)
    ck("the profile stays, its locks go", open(w + "/left").read().split() == ["Preferences"])
    rc, n, _, w = launcher(args=("--remote-debugging-address=127.0.0.1", "--remote-debugging-port=1", "about:blank"))
    ck("the arguments of NVIDIA's service are passed on", open(w + "/args").read().splitlines()[-3:] == [
        "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=1", "about:blank"])
    dead = subprocess.Popen(["/usr/bin/true"])
    dead.wait()
    rc, n, took, w = launcher(lock="sandbox-%d" % dead.pid)
    ck("a lock of a dead one is removed", n == 1 and took < 5 and "SingletonLock" not in open(w + "/left").read())

    def sleeper():
        SLEEPERS.append(subprocess.Popen(["/bin/sleep", "120"], start_new_session=True))
        return SLEEPERS[-1]

    p, port = sleeper(), free_port()
    a = Answering(port)
    rc, n, took, _ = launcher(lock="sandbox-%d" % p.pid, port=port)
    ck("a living one that answers: not started twice", rc == 0 and n == 0 and p.poll() is None and took < 3, (rc, n, took))
    a.close()
    port = free_port()
    a = Answering(port, wait=3)
    rc, n, took, _ = launcher(lock="sandbox-%d" % p.pid, port=port)
    ck("a living, BUSY one is waited for and not started twice", rc == 0 and n == 0 and p.poll() is None and took >= 2.5, (rc, n, took))
    a.close()
    port = free_port()
    a = Answering(port, wait=999)
    rc, n, took, w = launcher(lock="my-host-name-%d" % p.pid, port=port, patience=3)
    time.sleep(0.2)
    ck("one that stays silent is ended first, then ONE new one starts", rc == 0 and n == 1 and p.poll() == -9 and took >= 3, (rc, n, p.poll(), took))
    a.close()
    p.wait()
    for lock in ("sandbox-1", "sandbox-0", "sandbox-", "sandbox", "sandbox-12x", "sandbox--5", "sandbox-$(touch x)"):
        rc, n, took, _ = launcher(lock=lock)
        ck("a strange lock kills nobody: " + lock, rc == 0 and n == 1 and took < 5, (rc, n, took))

    # ------------------------------------------------------------ F. all our files
    print("F. no program asks for its own full name")
    for f in sorted(os.listdir(APP)):
        if f.endswith((".py", ".sh")):
            with open(os.path.join(APP, f)) as h:
                text = h.read()
            ck(f, not re.search(r"getfqdn|gethostby|platform\.node|import platform|http\.server|\bhostname -f", text))

    # ------------------------------------------------------------ G. nothing stays
    print("G. nothing stays behind")
    ck("of all runs above, no program is left", living(ROOT + "/") == [], living(ROOT + "/"))
    h = subprocess.Popen([sys.executable, os.path.abspath(__file__), "--hold"], stdout=subprocess.PIPE, start_new_session=True)
    try:
        d = json.loads(h.stdout.readline() or b"{}")
        n = len(living(d["root"] + "/")) if d.get("ready") else 0
        ck("(setup) a second copy of this suite has a whole run going", n >= 9, (d, n))
        os.killpg(h.pid, signal.SIGKILL)
        h.wait()
        end = time.monotonic() + 8
        while living(d["root"] + "/") and time.monotonic() < end:
            time.sleep(0.2)
        ck("killed hard: within seconds all its programs are gone too", living(d["root"] + "/") == [], living(d["root"] + "/"))
    finally:
        h.poll() is None and os.killpg(h.pid, signal.SIGKILL)
        h.wait()
        h.stdout.close()
        for _, pid in living(d["root"] + "/") if d.get("root") else ():
            os.kill(pid, signal.SIGKILL)
        if d.get("root"):
            shutil.rmtree(d["root"], ignore_errors=True)
finally:
    for p in SLEEPERS:
        if p.poll() is None:
            p.kill()
            p.wait()
    for _, pid in living(ROOT + "/"):
        os.kill(pid, signal.SIGKILL)
    shutil.rmtree(ROOT, ignore_errors=True)

print("TESTS %d passed %d failed" % (OK, BAD))
sys.exit(1 if BAD else 0)
