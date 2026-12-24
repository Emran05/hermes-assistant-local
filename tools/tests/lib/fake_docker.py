#!/usr/bin/env python3
"""A pretend `docker` for the sandbox-computer suites. It starts nothing.

AS A PROGRAM (dashboard/sandbox_box.py calls it through HERMES_SBX_DOCKER, which
counts only with HERMES_TESTS_OFFLINE=1). Its folder is $HOME/fake-docker/:

    calls.jsonl   one line per call: {"argv": [...], "stdin": "..."}
                  (argv without the program name; stdin is the first line for
                  the two `run`s, everything for the other calls)
    plan.json     {"<verb>": [<act>, ...]}: one act per call, the last repeats
    state.json    what the `run` calls asked for; `inspect` answers from it

    verbs: run-gate run-box exec inspect image kill rm ps build other
    act:   {"out": str, "err": str, "code": int, "lines": [...], "live": bool,
            "hang": seconds, "flood": bytes, "reply": {...}, "default": bool,
            "create": seconds}

`lines` are printed one by one: a dict as JSON, a string as it is, a number is
a pause in seconds. `live` keeps a `run` alive until its input ends or it is
killed. `flood` writes that many bytes first. `hang` waits before answering.
`create` (the `run`s): the ENGINE makes the container that much later, also when
the docker program was killed meanwhile; only then the program writes the ID
file and starts it. ps, inspect and rm know one that was made but never started.
`reply` (exec only) is a client answer: its fields are laid over a good one, and
`look` over a good look. `default` answers as if there were no plan.

Without a plan: `run` writes a 64-hex ID to its cidfile, prints `up` or `ready`
and lives until its input ends; `inspect` answers what that `run` asked for;
`image` is a right image; `exec` is an empty page with a good picture (and the
right output for the self-test's commands); `kill`, `rm`, `ps`: all gone.

AS A MODULE: install(), plan(), calls(), reply(), png(), FakeEngine, FakeModel,
and Bench: the real dashboard/server.py in a scratch home with all three.
Works on Python 3.9 and later (the program may run under the system python3).
"""
import atexit
import base64
import contextlib
import fcntl
import hashlib
import json
import os
import re
import select
import signal
import socket
import struct
import sys
import tempfile
import threading
import time
import zlib

PIC_W, PIC_H = 1024, 768
BLANK = {"src": "blank", "url": "", "title": "", "see": True, "above": 0, "below": 0,
         "above_n": 0, "below_n": 0, "tabs": 1, "follow": False, "rows": [], "more": 0,
         "png": "good"}


# ---------------------------------------------------------------- pictures and answers
def _chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


def png(shade=0, w=PIC_W, h=PIC_H, extra=b""):
    """A plain RGB picture in one shade; `extra` = raw chunks after the header."""
    px = (b"\0" + bytes([shade & 255]) * (3 * w)) * h
    return (b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + extra + _chunk(b"IDAT", zlib.compress(px, 1)) + _chunk(b"IEND", b""))


def reply(look=None, **over):
    """One client answer as a dict. look=None: the good blank look;
    look=False: no look at all. png "good" (or a shade number) is a real picture."""
    d = {"v": 1, "ok": True, "err": None, "out": None, "code": None, "cut": False,
         "ms": {"do": 10, "look": 20}, "room": {"pids": 90, "mem": 700000000}}
    if look is False:
        d["look"] = None
    else:
        lk = dict(BLANK)
        lk.update(look or {})
        if lk["png"] == "good" or (isinstance(lk["png"], int) and not isinstance(lk["png"], bool)):
            lk["png"] = base64.b64encode(png(0 if lk["png"] == "good" else lk["png"])).decode()
        d["look"] = lk
    d.update(over)
    return d


# ---------------------------------------------------------------- the folder
def _home(home=None):
    return os.path.join(home or os.environ.get("HOME") or os.path.expanduser("~"), "fake-docker")


def install(home):
    """Make the folder and a small starter that uses THIS interpreter.
    -> the path for HERMES_SBX_DOCKER."""
    d = _home(home)
    os.makedirs(d, exist_ok=True)
    p = os.path.join(d, "pretend-docker")
    with open(p, "w") as f:
        f.write('#!/bin/sh\nexec "%s" -I -S "%s" "$@"\n' % (sys.executable, os.path.abspath(__file__)))
    os.chmod(p, 0o755)
    return p


def plan(home, acts=None):
    """Set the plan (None or {}: no plan) and start counting anew."""
    d = _home(home)
    os.makedirs(d, exist_ok=True)
    with _locked(d):
        _put(os.path.join(d, "plan.json"), acts or {})
        _put(os.path.join(d, "counts.json"), {})


def forget(home):
    """Empty the record of calls and what was run."""
    d = _home(home)
    with _locked(d):
        for n in ("calls.jsonl", "state.json"):
            with contextlib.suppress(OSError):
                os.remove(os.path.join(d, n))


def calls(home, verb=None):
    """[{"argv", "stdin", "verb"}] so far, oldest first."""
    out = []
    try:
        with open(os.path.join(_home(home), "calls.jsonl")) as f:
            for ln in f:
                c = json.loads(ln)
                c["verb"] = verb_of(c["argv"])
                if verb is None or c["verb"] == verb:
                    out.append(c)
    except OSError:
        pass
    return out


def alive(home):
    """IDs of pretend containers that are still running."""
    st = _get(os.path.join(_home(home), "state.json"), {})
    return [i for i, c in st.items() if c.get("alive") and _runs(c.get("pid"))]


def made(home):
    """IDs of pretend containers that were made, never started and not removed."""
    d = _home(home)
    return [i for i, c in _get(os.path.join(d, "state.json"), {}).items()
            if c.get("made") and not os.path.exists(os.path.join(d, "gone-" + i))]


def end_all(home):
    """Every pretend container dies at once, as when OrbStack ends."""
    for c in _get(os.path.join(_home(home), "state.json"), {}).values():
        if c.get("alive") and _runs(c.get("pid")):
            with contextlib.suppress(OSError):
                os.kill(c["pid"], signal.SIGKILL)


def _runs(pid):
    try:
        os.kill(pid, 0)                 # a killed program could not say that it ended
        return True
    except (OSError, TypeError):
        return False


@contextlib.contextmanager
def _locked(d):
    with open(os.path.join(d, "lock"), "a") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        yield


def _get(path, default):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def _put(path, obj):
    tmp = "%s.%d" % (path, os.getpid())
    with open(tmp, "w") as f:
        json.dump(obj, f)
    os.replace(tmp, path)


# ---------------------------------------------------------------- reading a command
def rest_of(argv):
    """The words after docker's own options (--host X --config Y)."""
    i = 0
    while i < len(argv) and argv[i].startswith("-"):
        i += 1 if "=" in argv[i] else 2
    return argv[i:]


def verb_of(argv):
    r = rest_of(argv)
    if not r:
        return "other"
    if r[0] == "run":
        return "run-gate" if "hermes-sbx-gate" in r else "run-box"
    if r[0] in ("exec", "inspect", "kill", "rm", "ps"):
        return r[0]
    if r[:2] == ["image", "inspect"]:
        return "image"
    if r[0] in ("build", "buildx"):
        return "build"
    return "other"


ONE = ("--rm", "-i", "--read-only", "--init", "--no-healthcheck")      # options without a value


def parse_run(r):
    """`run ...` -> ({option: [values]}, image, command)."""
    opt, i = {}, 1
    while i < len(r) and r[i].startswith("-"):
        if r[i] in ONE:
            opt.setdefault(r[i], []).append(True)
            i += 1
        elif "=" in r[i] and r[i].startswith("--"):
            k, v = r[i].split("=", 1)
            opt.setdefault(k, []).append(v)
            i += 1
        else:
            opt.setdefault(r[i], []).append(r[i + 1] if i + 1 < len(r) else "")
            i += 2
    return opt, (r[i] if i < len(r) else ""), r[i + 1:]


def _bytes(v):
    m = re.match(r"(\d+)([kmg]?)", v or "0")
    return int(m.group(1)) * {"": 1, "k": 1 << 10, "m": 1 << 20, "g": 1 << 30}[m.group(2)]


def inspected(cid, run_words):
    """What `docker inspect` would say about a container made by `run_words`."""
    o, img, cmd = parse_run(run_words)

    def one(k, d=""):
        return (o.get(k) or [d])[-1]
    gate = one("--name") == "hermes-sbx-gate"
    vol = hashlib.sha256(("vol" + (cid if gate else one("--volumes-from").split(":")[0])).encode()).hexdigest()
    return {
        "Id": cid, "Name": "/" + one("--name"), "Image": img, "State": {"Running": True, "Status": "running"},
        "Config": {"Labels": dict(x.split("=", 1) for x in o.get("--label", [])), "User": one("--user"),
                   "Hostname": one("--hostname"), "Image": img, "Cmd": cmd or None,
                   "Entrypoint": o.get("--entrypoint") or ["/usr/bin/python3", "-I", "-S", "-u", "/opt/hermes/start.py"],
                   "Volumes": {v: {} for v in o.get("--volume", [])} or None},
        "HostConfig": {
            "NetworkMode": one("--network", "default"), "Privileged": "--privileged" in o,
            "CapDrop": o.get("--cap-drop"), "CapAdd": o.get("--cap-add"),
            "ReadonlyRootfs": "--read-only" in o, "SecurityOpt": o.get("--security-opt"),
            "Binds": None, "PortBindings": {}, "Devices": [], "PidMode": "", "IpcMode": "private",
            "UsernsMode": "", "PidsLimit": int(one("--pids-limit", "0")), "Memory": _bytes(one("--memory")),
            "MemorySwap": _bytes(one("--memory-swap")), "ExtraHosts": o.get("--add-host"),
            "VolumesFrom": o.get("--volumes-from"), "AutoRemove": "--rm" in o,
            "Tmpfs": dict(x.split(":", 1) for x in o.get("--tmpfs", [])) or None,
            "NanoCpus": int(float(one("--cpus", "0")) * 10 ** 9), "PublishAllPorts": "-P" in o, "GroupAdd": o.get("--group-add"),
            "DeviceRequests": None, "DeviceCgroupRules": None, "Links": None, "UTSMode": "", "CgroupnsMode": "private",
            "LogConfig": {"Type": one("--log-driver", "json-file"), "Config": {}}, "Init": "--init" in o,
            "RestartPolicy": {"Name": "no", "MaximumRetryCount": 0},
            "MaskedPaths": ["/proc/asound", "/proc/acpi", "/proc/kcore", "/proc/keys", "/sys/firmware"],
            "ReadonlyPaths": ["/proc/bus", "/proc/fs", "/proc/irq", "/proc/sys", "/proc/sysrq-trigger"]},
        "Mounts": [{"Type": "volume", "Name": vol, "Source": "", "Destination": "/s", "Driver": "local",
                    "Mode": "" if gate else "ro", "RW": gate, "Propagation": ""}]}


# ---------------------------------------------------------------- the program
def _emit(text):
    try:
        sys.stdout.write(text)
        sys.stdout.flush()
        return True
    except (OSError, ValueError):
        return False


def _ran(cmd):
    """The self-test's commands, answered the way the real image must."""
    if "stat -c" in cmd:
        return "10002 10001 750\n", 0
    if "http_connect" in cmd:
        hosts = re.search(r"for h in (.+?); do", cmd)
        names = [x.strip("'\"") for x in hosts.group(1).split()] if hosts else []
        return "".join("%s 403\n" % h for h in names), 0
    if "--noproxy '*'" in cmd:
        hosts = re.search(r"for u in (.+?); do", cmd)
        names = [x.strip("'\"") for x in hosts.group(1).split()] if hosts else []
        return "".join("%s 7\n" % h for h in names), 0
    m = re.match(r"sleep (\d+(?:\.\d+)?)", cmd)
    if m:
        time.sleep(float(m.group(1)))
        return "", 0
    m = re.match(r"echo (.*)\Z", cmd, re.S)
    return (m.group(1) + "\n" if m else ""), 0


def _exec_default(d, stdin):
    """One client at a time, as in the image."""
    with open(os.path.join(d, "step.lock"), "a") as f:
        try:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            return reply(False, ok=False, err="not_ready")
        try:
            a = (json.loads(stdin) or {}).get("a") or {}
        except ValueError:
            a = {}
        if a.get("action") == "run":
            out, code = _ran(str(a.get("command")))
            return reply(out=out, code=code)
        if a.get("url") == "http://host.docker.internal:7788/":     # the self-test: the guard's own page
            return reply({"src": "page", "url": a["url"], "rows": [{"t": "The sandbox computer may not open this (name)."}]})
        return reply()


def _live(d, cid):
    """Until the input ends (0) or somebody killed this container (137)."""
    while True:
        r, _, _ = select.select([0], [], [], 0.05)
        if r and not os.read(0, 65536):
            return 0
        if os.path.exists(os.path.join(d, "gone-" + cid)):
            return 137


def _run(d, act, verb, r):
    o, _, _ = parse_run(r)
    cidfile = (o.get("--cidfile") or [""])[-1]
    if cidfile and os.path.exists(cidfile):
        sys.stderr.write("docker: container ID file found, make sure the other container isn't running or delete %s\n" % cidfile)
        return 125
    cid = os.urandom(32).hex()
    if act.get("create"):
        pid = os.fork()
        if not pid:                     # the engine: not this program's child in any way that matters
            os.setsid()
            for fd in (0, 1, 2):
                os.close(fd)
            time.sleep(act["create"])
            with _locked(d):
                st = _get(os.path.join(d, "state.json"), {})
                st[cid] = {"argv": r, "alive": False, "made": True}
                _put(os.path.join(d, "state.json"), st)
            os._exit(0)
        os.waitpid(pid, 0)
    if not act.get("nocid"):
        with _locked(d):
            st = _get(os.path.join(d, "state.json"), {})
            st[cid] = {"argv": r, "alive": True, "pid": os.getpid()}
            _put(os.path.join(d, "state.json"), st)
        if cidfile:
            with open(cidfile, "w") as f:
                f.write(cid)
    code = act.get("code", 0)
    try:
        lines = act.get("lines")
        if lines is None:
            lines = [{"t": "up"}] if verb == "run-gate" else [
                {"t": "stage", "p": "screen"}, {"t": "stage", "p": "browser"}, {"t": "stage", "p": "controls"},
                {"t": "ready", "proto": 1, "see": True}]
        for x in lines:
            if isinstance(x, (int, float)) and not isinstance(x, bool):
                end = time.monotonic() + x
                while time.monotonic() < end:
                    q, _, _ = select.select([0], [], [], min(0.05, max(0, end - time.monotonic())))
                    if q and not os.read(0, 65536):
                        return 0
                continue
            if not _emit((json.dumps(x) if isinstance(x, dict) else str(x)) + "\n"):
                return 0
        if act.get("live", "code" not in act):
            code = _live(d, cid)
    finally:
        with _locked(d):
            st = _get(os.path.join(d, "state.json"), {})
            if cid in st:
                st[cid]["alive"] = False
                _put(os.path.join(d, "state.json"), st)
    return code


def _default(d, verb, r, stdin):
    if verb == "exec":
        return json.dumps(_exec_default(d, stdin)), "", 0
    if verb == "image":
        return json.dumps({"Id": r[-1], "Created": "2026-12-22T00:00:00Z", "Config": {"Labels": {
            "hermes.sandbox.image": "1", "hermes.sandbox.proto": "1", "hermes.sandbox.recipe": "0" * 64}}}) + "\n", "", 0
    if verb == "inspect":
        with _locked(d):
            st = _get(os.path.join(d, "state.json"), {})
        c = st.get(r[-1])
        if c and (c.get("alive") or c.get("made")):
            return json.dumps(inspected(r[-1], c["argv"])) + "\n", "", 0
        for i, c in st.items():         # a volume's name, while its gate lives
            if c.get("alive") and inspected(i, c["argv"])["Mounts"][0]["Name"] == r[-1]:
                return json.dumps({"Name": r[-1], "Driver": "local"}) + "\n", "", 0
        return "", "Error: No such object: %s\n" % r[-1], 1
    if verb in ("kill", "rm"):
        ids = [x for x in r[1:] if not x.startswith("-")]
        for i in ids:
            if re.match(r"[0-9a-f]{64}\Z", i):
                open(os.path.join(d, "gone-" + i), "w").close()
        return "".join(i + "\n" for i in ids), "", 0
    if verb == "ps":
        return "".join(i + "\n" for i in made(None)), "", 0
    return "", "", 0


def main(argv):
    d = _home()
    os.makedirs(d, exist_ok=True)
    verb, r = verb_of(argv), rest_of(argv)
    stdin = ""
    if verb == "run-gate":
        q, _, _ = select.select([0], [], [], 3)
        if q:
            b = b""
            while not b.endswith(b"\n"):
                c = os.read(0, 1)
                if not c:
                    break
                b += c
            stdin = b.decode("utf-8", "replace")
    elif verb != "run-box":
        stdin = sys.stdin.buffer.read().decode("utf-8", "replace")
    with _locked(d):
        with open(os.path.join(d, "calls.jsonl"), "a") as f:
            f.write(json.dumps({"argv": argv, "stdin": stdin}) + "\n")
        acts = _get(os.path.join(d, "plan.json"), {}).get(verb) or []
        n = _get(os.path.join(d, "counts.json"), {})
        i = n.get(verb, 0)
        n[verb] = i + 1
        _put(os.path.join(d, "counts.json"), n)
    act = acts[min(i, len(acts) - 1)] if acts else {"default": True}
    if act.get("hang"):
        time.sleep(act["hang"])
    if act.get("flood"):
        left, b = int(act["flood"]), b"x" * 65536
        while left > 0:
            try:
                left -= os.write(1, b[:left])
            except OSError:
                return 1
    if verb in ("run-gate", "run-box"):
        sys.stderr.write(act.get("err", ""))
        if act.get("out"):
            _emit(act["out"])
        return _run(d, act, verb, r)
    if "reply" in act:
        ov = dict(act["reply"])
        out, err, code = json.dumps(reply(ov.pop("look", None), **ov)), act.get("err", ""), act.get("code", 0)
    elif act.get("default") or not set(act) - {"hang"}:
        out, err, code = _default(d, verb, r, stdin)
    else:
        out, err, code = act.get("out", ""), act.get("err", ""), act.get("code", 0)
        out += "".join((json.dumps(x) if isinstance(x, dict) else str(x)) + "\n" for x in act.get("lines") or [])
    sys.stderr.write(err)
    _emit(out)
    return code


# ---------------------------------------------------------------- for the suites
class FakeEngine:
    """The engine's socket. mode: "ok" answers the ping, "error" says 500,
    "silent" takes the connection and never answers. stop() = OrbStack ended."""

    def __init__(self, mode="ok"):
        self.mode, self.pings = mode, 0
        self.dir = tempfile.mkdtemp(prefix="sbxe")
        atexit.register(self.stop)
        self.path = os.path.join(self.dir, "s")
        self.held = []
        self.s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.s.bind(self.path)
        self.s.listen(16)
        threading.Thread(target=self._serve, daemon=True).start()

    def _serve(self):
        while True:
            try:
                c, _ = self.s.accept()
            except OSError:
                return
            self.pings += 1
            if self.mode == "silent":
                self.held.append(c)
                continue
            with contextlib.suppress(OSError):
                c.settimeout(2)
                c.recv(4096)
                c.sendall(b"HTTP/1.1 500 no\r\nConnection: close\r\n\r\n" if self.mode == "error" else
                          b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nOK")
            c.close()

    def stop(self):
        with contextlib.suppress(OSError):
            os.remove(self.path)
        with contextlib.suppress(OSError):
            os.rmdir(self.dir)
        self.s.close()
        for c in self.held:
            c.close()


class FakeModel:
    """A model server on loopback. `answers`: one item per request, the last
    repeats. An item: a string (streamed as it is), a dict (sent as JSON text),
    a function(request body) -> item, or a special one:
        FakeModel.http(400)          an error status
        FakeModel.hang(seconds)      headers, then nothing for that long
        FakeModel.mute(seconds)      not even headers
        FakeModel.slow(text, pause)  the text in small pieces with pauses
        FakeModel.cut(text)          the text, then the connection drops
        FakeModel.whole(text)        one JSON body, not a stream
    seen: every request body. closed: how many streams the client closed early."""

    def __init__(self, answers=()):
        self.answers, self.seen, self.paths, self.closed, self.i = list(answers), [], [], 0, 0
        self.lock = threading.Lock()
        self.s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.s.bind(("127.0.0.1", 0))
        self.s.listen(16)
        self.port = self.s.getsockname()[1]
        self.url = "http://127.0.0.1:%d/v1/models" % self.port
        threading.Thread(target=self._serve, daemon=True).start()

    http = staticmethod(lambda code: ("http", code))
    hang = staticmethod(lambda s: ("hang", s))
    mute = staticmethod(lambda s: ("mute", s))
    slow = staticmethod(lambda text, pause=0.05: ("slow", text, pause))
    cut = staticmethod(lambda text: ("cut", text))
    whole = staticmethod(lambda text: ("whole", text))

    def script(self, *answers):
        with self.lock:
            self.answers, self.i = list(answers), 0

    def stop(self):
        self.s.close()

    def _serve(self):
        while True:
            try:
                c, _ = self.s.accept()
            except OSError:
                return
            threading.Thread(target=self._one, args=(c,), daemon=True).start()

    def _one(self, c):
        try:
            c.settimeout(60)
            buf = b""
            while b"\r\n\r\n" not in buf:
                b = c.recv(65536)
                if not b:
                    return
                buf += b
            head, body = buf.split(b"\r\n\r\n", 1)
            line = head.split(b"\r\n", 1)[0].decode()
            m = re.search(rb"(?i)content-length: *(\d+)", head)
            need = int(m.group(1)) if m else 0
            while len(body) < need:
                b = c.recv(65536)
                if not b:
                    return
                body += b
            if line.startswith("GET"):
                c.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}")
                return
            req = json.loads(body or b"{}")
            with self.lock:
                self.seen.append(req)
                self.paths.append(line)
                a = self.answers[min(self.i, len(self.answers) - 1)] if self.answers else ""
                self.i += 1
            if callable(a):
                a = a(req)
            self._answer(c, a)
        except OSError:
            pass
        finally:
            c.close()

    def _gone(self, c):
        r, _, _ = select.select([c], [], [], 0)
        if not r:
            return False
        try:
            return not c.recv(1, socket.MSG_PEEK)
        except OSError:
            return True

    def _wait(self, c, s):
        end = time.monotonic() + s
        while time.monotonic() < end:
            if self._gone(c):
                self.closed += 1
                return False
            time.sleep(0.02)
        return True

    def _answer(self, c, a):
        kind = a[0] if isinstance(a, tuple) else "text"
        if kind == "http":
            c.sendall(("HTTP/1.1 %d x\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}" % a[1]).encode())
            return
        if kind == "mute":
            self._wait(c, a[1])
            return
        text = a[1] if kind in ("slow", "cut", "whole") else ("" if kind == "hang" else a)
        if isinstance(text, dict):
            text = json.dumps(text, ensure_ascii=False)
        if kind == "whole":
            b = json.dumps({"choices": [{"message": {"role": "assistant", "content": text}}]}).encode()
            c.sendall(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: %d\r\n"
                      b"Connection: close\r\n\r\n" % len(b) + b)
            return
        c.sendall(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n")
        if kind == "hang":
            self._wait(c, a[1])
            return
        size = 4 if kind == "slow" else 24
        for i in range(0, len(text), size):
            d = {"choices": [{"index": 0, "delta": {"content": text[i:i + size]}}]}
            try:
                c.sendall(b"data: " + json.dumps(d).encode() + b"\n\n")
            except OSError:              # it hung up while this was being sent, not while waiting
                self.closed += 1
                return
            if kind == "slow" and not self._wait(c, a[2]):
                return
        if kind != "cut":
            c.sendall(b"data: [DONE]\n\n")


class _Err:
    """Everything the dashboard writes to stderr, kept for the "no sandbox text in a log" checks."""

    def __init__(self):
        self.text = ""

    def write(self, t):
        self.text += t
        return len(t)

    def flush(self):
        pass


def _guard(home):
    """The owner's calendar, reminders and shortcuts are out of reach, also for a
    suite started by hand: run.sh loads the offline guard, nothing else does. The
    index sweep and Needs-you ask the calendar, and HOME does not move that."""
    tools = os.path.join(home, "owner-tools")
    os.makedirs(tools, exist_ok=True)
    for name in ("icalBuddy", "osascript", "shortcuts"):
        with open(os.path.join(tools, name), "w") as f:
            f.write("#!/bin/sh\nexit 0\n")
        os.chmod(f.name, 0o755)
    os.environ["PATH"] = tools + os.pathsep + os.environ.get("PATH", "/usr/bin:/bin")
    if not getattr(sys.modules.get("usercustomize"), "HERMES_OFFLINE_GUARD", False):
        sys.modules.pop("usercustomize", None)
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import usercustomize
        if not usercustomize.HERMES_OFFLINE_GUARD:
            raise SystemExit("the offline guard did not load")


class Bench:
    """The real server module in a scratch home, with a pretend docker, engine
    and model. Nothing of the owner's is read, no server listens.

        b = Bench(repo)
        v = b.run([{"action": "done", "result": "x"}])      a whole session -> its view
    """
    IMG, RECIPE = "sha256:" + "a" * 64, "b" * 64
    OWNER = {"Origin": "http://127.0.0.1:7788", "Host": "127.0.0.1:7788", "Sec-Fetch-Site": "same-origin"}
    ENDED = ("finished", "stopped", "limit", "stuck", "failed")
    OPEN = {"action": "open_url", "url": "https://example.com/"}
    DONE = {"action": "done", "result": "All good"}

    def __init__(self, repo, home=None, setup=True, quiet=True):
        self.scratch = home is None
        if home is None:
            home = tempfile.mkdtemp(prefix="sbx")
        self.home, self.data = home, os.path.join(home, ".hermes", "dashboard")
        os.makedirs(os.path.join(self.data, "chats"), exist_ok=True)
        self.engine, self.model = FakeEngine(), FakeModel()
        os.environ.update(HOME=home, HERMES_TESTS_OFFLINE="1", HERMES_SBX_DOCKER=install(home), HERMES_SBX_SOCK=self.engine.path)
        _guard(home)
        dash = os.path.join(repo, "dashboard")
        if dash not in sys.path:
            sys.path.insert(0, dash)
        self.err = _Err()
        if quiet:
            sys.stderr = self.err

            def hook(*a):
                sys.stderr = sys.__stderr__
                sys.stderr.write(self.err.text[-3000:])
                sys.__excepthook__(*a)
            sys.excepthook = hook
        # Loading server.py starts the dashboard's own loops (briefs, evals,
        # index, inbox). None of them may run in here: they would call the
        # hermes program and the feeds. The threads of a session start later.
        start, threading.Thread.start = threading.Thread.start, lambda t: None
        try:
            import server
        finally:
            threading.Thread.start = start
        self.S, self.box = server, server._sbx_box
        self.fast = self.slow = 0.0             # added to the two clocks
        self.kicks, self.holds, self.busy = [], [], False
        self.on = {"model": True, "room": True, "paused": False, "pausing": False, "id": "pretend/model"}
        S = server
        S._sbx_mono = lambda: time.monotonic() + self.fast
        # Not time.time(): this Mac may really sleep during a suite, and then a
        # session ends, rightly. Here only a test's own `slow` parts the clocks.
        ahead = time.time() - time.monotonic()
        S._sbx_wall = lambda: S._sbx_mono() + ahead + self.slow
        S.MODEL_URL = self.model.url
        S.model_online = lambda *a, **k: self.on["model"]
        S.agent_wake = lambda *a, **k: self.on["model"]
        S.mlx_admission = lambda *a, **k: (self.on["room"], 1.0, 50.0)
        S.agent_paused = lambda: self.on["paused"]
        S.agent_pausing = lambda: self.on["pausing"]
        S.active_model = lambda: self.on["id"]
        S.chat_jobs_active = lambda *a, **k: self.busy
        S._prewarm_kick = self.kicks.append
        S._ADV_FACTS = dict(getattr(S, "_ADV_FACTS", {}), **{"pretend/model": {"vision": True}})
        if setup:
            self.setup()

    def setup(self):
        self.box.write_setup(self.IMG, self.RECIPE, 5, 3.2)

    # ---- routes
    def post(self, path, body=None, headers=None):
        """-> (answer, HTTP code). headers None: the dashboard window."""
        c = self.S.RouteCtx({}, {} if body is None else body, "/api/sandbox/" + path,
                            self.OWNER if headers is None else headers)
        r = self.S.POST_ROUTES["/api/sandbox/" + path](c)
        return r if isinstance(r, tuple) else (r, 200)

    def state(self, headers=()):
        return self.S.GET_ROUTES["/api/sandbox/state"](self.S.RouteCtx({}, {}, "/api/sandbox/state", dict(headers)))

    def view(self):
        return self.post("view")[0]

    # ---- sessions
    @property
    def s(self):
        return self.S._SBX["s"]

    def fresh(self, answers=(), acts=None):
        """Forget the last session and start counting anew."""
        S = self.S
        self.idle()
        with S._SBX_LOCK:
            S._SBX.update(s=None, ask=None, ended=None, dismissed=None, stale=None, starts=[])
            S._SBX_SHOTS.clear()
        S._SBX_ENGINE.update(at=None)
        self.fast = self.slow = 0.0
        self.busy = False
        self.on.update(model=True, room=True, paused=False, pausing=False, id="pretend/model")
        del self.kicks[:]
        self.model.script(*answers)
        self.model.seen, self.model.closed = [], 0
        forget(self.home)
        plan(self.home, acts)

    def start(self, goal="Find it", **body):
        return self.post("start", dict({"goal": goal}, **body))

    def wait(self, *states, **k):
        """Until the session is in one of these states -> bool."""
        return self.until(lambda: self.S._sbx_state()[0] in states, k.get("s", 20))

    @staticmethod
    def until(f, s=20):
        end = time.monotonic() + s
        while not f():
            if time.monotonic() > end:
                return False
            time.sleep(0.02)
        return True

    def idle(self, s=30):
        """Until no session runs, and its worker did everything it does at the end."""
        return self.until(lambda: not self.S._sbx_running() and not any(
            t.name in ("sandbox", "sandbox-watch", "sandbox-queue") and t.is_alive() for t in threading.enumerate()), s)

    def run(self, answers, acts=None, goal="Find it", s=40):
        """One whole session -> the view after it."""
        self.fresh(answers, acts)
        r, code = self.start(goal)
        if code != 200:
            return r
        self.idle(s)
        return self.view()

    def turns(self):
        """What the model was asked, as text, one item per call."""
        out = []
        for q in self.model.seen:
            c = q["messages"][1]["content"]
            out.append(c if isinstance(c, str) else "".join(x.get("text", "") for x in c))
        return out

    def rows(self):
        """The recorder's rows, oldest first."""
        import sqlite3
        c = sqlite3.connect(self.S.REC_DB)
        try:
            return c.execute("select tool_call_id, tool, target, kind, reversible, summary, source, origin "
                             "from actions order by rowid").fetchall()
        finally:
            c.close()

    def finish(self, passed, failed):
        """The last call of a suite: the summary line, tidy up, exit. Hard,
        because threads of the dashboard may still wait for something."""
        import shutil
        print("TESTS %d passed %d failed" % (passed, failed), flush=True)
        self.idle(5)
        self.engine.stop()
        if self.scratch:
            shutil.rmtree(self.home, True)
        os._exit(1 if failed else 0)

    def clean(self):
        """Nothing runs any more and no ID file is left."""
        d = self.box.RUN_DIR
        return self.until(lambda: not alive(self.home), 5) and not (os.path.isdir(d) and os.listdir(d))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
