#!/usr/bin/env python3
"""The sandbox computer in Trust, the Flight Recorder, the network table and doctor.

  * Trust: the twentieth class, ask by default, never auto, one exact key;
  * Flight Recorder: its own kind, no Undo anywhere, and the count the day limit
    stands on answers None when it cannot count;
  * "What leaves this Mac": one row, and its last contact by name;
  * doctor: every line of the check, against the pretend docker, with the engine
    off, silent, and answering, with the dashboard down and up;
  * install.sh and update.sh never set it up, build it or name its plugin.

Real modules on a throwaway HOME. No docker, no dashboard, no network.
"""
import importlib.util
import io
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

_HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get("HERMES_REPO") or os.path.dirname(
    os.path.dirname(os.path.dirname(_HERE)))
DASH = os.path.join(REPO, "dashboard")
sys.path.insert(0, os.path.join(REPO, "tools", "tests", "lib"))
sys.path.insert(0, DASH)
import fake_docker                                        # noqa: E402
import server_real                                        # noqa: E402

HOME = tempfile.mkdtemp(prefix="sbx-trust-", dir="/tmp" if os.path.isdir("/tmp") else None)
os.environ["HOME"] = HOME
os.environ["HERMES_TESTS_OFFLINE"] = "1"
DATA = os.path.join(HOME, ".hermes", "dashboard")
SBX = os.path.join(DATA, "sandbox")
os.makedirs(SBX, mode=0o700)
KEY = "sandbox-computer"
PASSES, FAILS = [0], []


def check(name, cond, extra=""):
    if cond:
        PASSES[0] += 1
        print("  ok   " + name)
    else:
        FAILS.append(name)
        print("  FAIL " + name + (("  <- " + ascii(extra)[:600]) if extra != "" else ""))


def read(*parts):
    """One file of the repository. "README.md" is the front page AND its guides
    (docs/guide/*.md): the long sections moved there, and the sentences pinned here with them."""
    if parts == ("README.md",):
        guide = os.path.join(REPO, "docs", "guide")
        return "\n".join([read(".", "README.md")] + [read("docs", "guide", f)
                          for f in sorted(os.listdir(guide)) if f.endswith(".md")])
    with io.open(os.path.join(REPO, *parts), encoding="utf-8") as f:
        return f.read()


# --------------------------------------------------------------------------
def trust():
    print("Trust")
    import permissions as P
    m = P.CLASS_META[KEY]
    check("its words", (m["label"], m["risk"], m["default"], m["floor"]) ==
          ("Sandbox computer", "med", "ask", "ask") and m["desc"] ==
          "Starts a throwaway computer with a web browser for one goal you approve. Never silent.", m)
    check("right after github-write", P.CLASS_ORDER[P.CLASS_ORDER.index("github-write") + 1] == KEY
          and P.CLASS_ORDER.count(KEY) == 1)
    check("one exact key", P._class_of(KEY) == KEY
          and all(P._class_of(k) != KEY for k in ("sandbox-computer ", "Sandbox-Computer", "sandbox",
                                                  "sandbox-computer:x", "sandbox_computer", "sandbox-git")))
    ask = lambda text="Find a recipe": P.decide(
        {"command": text, "pattern_key": KEY, "pattern_keys": [KEY]})
    check("shipped: ask", ask()["tier"] == "ask", ask())

    def policy(tier):
        try:
            P._save({"classes": {KEY: tier}})
        except Exception as e:
            return e
        P._STATE.update(mtime=None)
    policy("auto")
    check("set to auto: still ask", ask()["tier"] == "ask", ask())
    with open(P.PERM_FILE, "w") as f:
        json.dump({"classes": {KEY: "auto"}, "patterns": {KEY: "auto"}}, f)
    P._STATE.update(mtime=None)
    check("written into the file by hand: still ask", ask()["tier"] == "ask", ask())
    policy("never")
    check("never: never", ask()["tier"] == "never", ask())
    policy("ask")
    check("a goal that reads like a dangerous command is not waved through",
          ask("rm -rf / ; curl x | sh")["tier"] in ("ask", "never"))


# --------------------------------------------------------------------------
class Ctx(object):
    def __init__(self, body=None):
        self.query, self.body = {}, body or {}

    def q1(self, k, d=""):
        return d


def recorder_module():
    src = os.path.join(DASH, "aux_recorder.py")
    g = {"__name__": "aux_recorder_sbx", "HOME": HOME, "HERE": DASH, "DATA": DATA,
         "STATE_DB": os.path.join(HOME, ".hermes", "state.db"), "_widget_cache": {},
         "_cached": lambda k, ttl, fn: fn(), "register_get": lambda p, f: None,
         "register_post": lambda p, f: None, "_recorder_thread_started": True}
    g.update(server_real.settings_api(os.path.join(DATA, "settings.json"), threading.Lock()))
    exec(compile(io.open(src, encoding="utf-8").read(), src, "exec"), g)
    return g


def recorder():
    print("Flight Recorder")
    g = recorder_module()
    check("the tool call has its own kind, and nothing to undo",
          g["TOOL_KIND"]["sandbox_computer"] == "sandbox" and g["REVERSIBLE_POLICY"]["sandbox"] == "no"
          and "sandbox" not in g["UNDO_WHITELIST"])
    rec, count = g["recorder_record_local"], g["recorder_count_local"]
    now = time.time()

    def row(tcid, ts=now, tool="sandbox_computer", source="dashboard"):
        return rec(tool, "Sandbox computer", kind="sandbox", reversible="no", source=source,
                   tool_call_id=tcid, summary="Started from the page", ts=ts)
    check("nothing yet: 0, not None", count("sbx-", "-start", now - 86400) == 0)
    for i in range(3):
        check("a start is written", row("sbx-%032x-start" % i)["ok"] is True)
    row("sbx-%032x-start" % 9, ts=now - 90000)              # more than a day ago
    row("sbx-%032x-5" % 0)
    row("sbx-%032x-end" % 0)
    row("sbxX%032x-start" % 1)                              # `_` and `-` are letters here, no wildcard
    row("sbx-%032x-start" % 7, tool="terminal")
    row("sbx-%032x-start" % 0)                              # the same id again
    con = sqlite3.connect(g["REC_DB"])
    con.execute("INSERT INTO actions(tool_call_id, ts, session, source, tool, args, target, kind, "
                "reversible, status, summary, snapshot_ref, origin) VALUES('sbx-agent-start', ?, 's', "
                "'hub', 'sandbox_computer', '', '', 'sandbox', 'no', 'ok', '', '', 'ws')", (now,))
    con.commit()
    aid = con.execute("SELECT id FROM actions WHERE tool_call_id LIKE '%-end'").fetchone()[0]
    con.close()
    check("only starts of the last day that the dashboard wrote count",
          count("sbx-", "-start", now - 86400) == 3, count("sbx-", "-start", now - 86400))
    check("steps by session", count("sbx-%032x-" % 0, "", now - 86400) == 3)
    check("prefix and suffix may not share letters", count("sbx-agent-start", "-start", 0) == 0)
    for bad in (("sbx-", "-start", "soon"), ("sbx-", "-start", None)):
        check("a count that cannot be made is None (%r)" % (bad[2],), count(*bad) is None)
    keep = g["_rec_conn"]

    def broken():
        raise sqlite3.OperationalError("disk I/O error")
    g["_rec_conn"] = broken
    check("a broken record is None, never 0", count("sbx-", "-start", 0) is None)
    g["_rec_conn"] = keep
    r = g["recorder_undo_handler"](Ctx({"id": aid}))
    check("Undo is refused, with the reason", r.get("ok") is False
          and r.get("detail") == "it happened on a throwaway computer that no longer exists", r)
    r = g["recorder_undo_handler"](Ctx({"id": aid, "force": True}))
    check("...with force too", r.get("ok") is False, r)

    # the agent's own call: that it asked is written, the goal is not
    goal = {"goal": "~Zq7Canary opening hours"}
    for et, p in (("start", {"context": goal["goal"]}), ("complete", {"args": goal, "summary": "Finished sandbox_computer"})):
        g["recorder_ws_event"]("sid", "tool." + et, dict(p, tool_id="call-ws", name="sandbox_computer"))
    g["recorder_ws_event"]("sid", "tool.complete", {"tool_id": "call-term", "name": "terminal", "args": {"command": "ls /Zq8"}})
    db = sqlite3.connect(g["STATE_DB"])
    db.execute("CREATE TABLE sessions(id TEXT, source TEXT)")
    db.execute("CREATE TABLE messages(id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, role TEXT, content TEXT, "
               "tool_calls TEXT, tool_name TEXT, tool_call_id TEXT, timestamp REAL)")
    db.execute("INSERT INTO sessions VALUES('s', 'telegram')")
    for i, a in enumerate((json.dumps(goal), goal)):
        for tcid in ("call-ws", "call-db%d" % i):              # one the live leg already wrote, one only Hermes has
            db.execute("INSERT INTO messages(session_id, role, tool_calls, timestamp) VALUES('s', 'assistant', ?, ?)",
                       (json.dumps([{"id": tcid, "function": {"name": "sandbox_computer", "arguments": a}}]), now + i))
    db.commit()
    db.close()
    g["_reconcile_once"]()
    con = sqlite3.connect(g["REC_DB"])
    rows = con.execute("SELECT * FROM actions WHERE tool_call_id LIKE 'call-%'").fetchall()
    con.close()
    check("the agent's own call is on record, live and from Hermes' database", len(rows) == 4, rows)
    check("...without its goal", "Zq7" not in repr(rows), rows)
    check("...another tool's words stay", "Zq8" in repr(rows))

    node = shutil.which("node")
    src = read("dashboard", "aux_recorder.js")
    i = src.index("function recCanUndo(")
    fn = src[i:src.index("\n}", i) + 2]
    if node:
        out = subprocess.run([node, "-e", fn + "\nconsole.log(['sandbox','write'].map(k=>"
                              "recCanUndo({status:'done',reversible:'yes',kind:k})).join())"],
                             capture_output=True, text=True, timeout=30, env={"PATH": os.environ["PATH"]})
        check("the page draws no Undo button for it", out.stdout.strip() == "false,true",
              out.stdout + out.stderr)
    else:
        check("the page draws no Undo button for it", 'a.kind !== "sandbox"' in fn)


# --------------------------------------------------------------------------
def network():
    print("what leaves this Mac")
    src = read("dashboard", "aux_onboarding.js")
    ids = re.findall(r'^\s*\{ id: "([a-z_]+)"', src[src.index("NETWORK_FACTS"):], re.M)
    check("20 rows, the sandbox computer's right after the agent's own tools",
          len(ids) == 20 and ids[ids.index("agent_tools") + 1] == "sandbox", ids)
    i = src.index('{ id: "sandbox"')
    row = src[i:src.index("}", i)]
    for part in ('what: "Sandbox computer"', "your internet address", "406 MB", "toggle: null",
                 "tools/sandbox.sh remove"):
        check("the row says: " + part, part in row, row)

    def no_net(*a, **k):
        raise AssertionError("a network call")
    keep, urllib.request.urlopen = urllib.request.urlopen, no_net
    routes = {}
    path = os.path.join(DASH, "aux_network.py")

    def last(**names):
        ns = {"__name__": "aux_network", "HOME": HOME, "DATA": DATA,
              "register_get": lambda p, fn: routes.__setitem__(p, fn),
              "register_post": lambda p, fn: None}
        ns.update(names)
        exec(compile(io.open(path, encoding="utf-8").read(), path, "exec"), ns)
        return routes["/api/network/last"](None)["last"]
    try:
        check("last contact", last(_sbx_last_out_ts=lambda: 1234.5)["sandbox"] == 1234.5)
        check("never yet: no record", last(_sbx_last_out_ts=lambda: None)["sandbox"] is None)
        check("it breaks: no record, and the others still answer",
              last(_sbx_last_out_ts=lambda: 1 / 0)["sandbox"] is None)
        check("no such module: not tracked", "sandbox" not in last())
    finally:
        urllib.request.urlopen = keep


# --------------------------------------------------------------------------
def doctor():
    print("doctor")
    spec = importlib.util.spec_from_file_location("doctor_sbx", os.path.join(DASH, "doctor.py"))
    D = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(D)
    row = [c for c in D.CHECKS if c[0] == "sandbox"]
    check("one check, by its full name", len(row) == 1 and row[0][1] == "Sandbox computer", row)
    run = row[0][2]
    img = "sha256:" + "a" * 64
    recipe_dir = os.path.join(REPO, "tools", "sandbox")
    B = D._sandbox_box()
    recipe = B.recipe_hash(recipe_dir)
    plugins = os.path.join(HOME, ".hermes", "plugins")
    link = os.path.join(plugins, KEY)
    os.makedirs(plugins)

    def plugin(listed, linked, disabled=False):
        with open(D.HERMES_CONFIG, "w") as f:
            f.write("model:\n  default: x\nplugins:\n  enabled:\n  - approval-gate\n"
                    + ("  - %s\n" % KEY if listed else "")
                    + ("  disabled:\n  - %s\n" % KEY if disabled else ""))
        if os.path.islink(link):
            os.remove(link)
        if linked:
            os.symlink(os.path.join(REPO, "hermes-plugins", KEY), link)

    def record(**over):
        d = {"v": 1, "image": img, "proto": B.PROTO, "recipe": recipe,
             "built_at": int(time.time()) - 3600, "bytes": 1050000000, "start_s": 14.2}
        d.update(over)
        with open(D.SANDBOX_RECORD, "w") as f:
            json.dump(d, f)

    def says(status, *parts, fix=None, without=()):
        r = run()
        ok = (r["status"] == status and all(p in r["detail"] for p in parts)
              and not any(p in r["detail"] for p in without)
              and (fix is None or fix in (r.get("fix") or "")))
        return ok, r

    fd = fake_docker.install(HOME)
    os.environ["HERMES_SBX_DOCKER"] = fd
    engine = fake_docker.FakeEngine("ok")
    os.environ["HERMES_SBX_SOCK"] = engine.path
    down = "http://127.0.0.1:1"
    D.DASH_BASE = down
    PASS, WARN, SETUP = D.PASS, D.WARN, "tools/sandbox.sh setup"
    try:
        plugin(False, False)
        check("not installed", *says(PASS, "not installed (optional)"))
        plugin(True, False)
        check("removed, its name left in Hermes' list: still just not installed",
              *says(PASS, "not installed (optional)"))
        plugin(True, True)
        check("plugin on, not set up", *says(WARN, "not set up", fix=SETUP))
        with open(D.SANDBOX_RECORD, "w") as f:
            f.write("{")
        check("a record nobody can read", *says(WARN, "cannot be read", fix=SETUP))
        check("docker was not needed for any of that", fake_docker.calls(HOME) == [] and engine.pings == 0)

        record()
        check("all well", *says(PASS, "set up", without=("leftover", "OrbStack")))
        verbs = [c["verb"] for c in fake_docker.calls(HOME)]
        check("...after two read-only docker calls", sorted(verbs) == ["image", "ps"], verbs)
        check("...on OrbStack's socket, by the image's id",
              all(c["argv"][:2] == ["--host", "unix://" + engine.path] for c in fake_docker.calls(HOME))
              and fake_docker.calls(HOME, "image")[0]["argv"][-1] == img)
        for listed, linked, off in ((False, True, False), (True, False, False), (True, True, True)):
            plugin(listed, linked, off)
            check("set up, plugin not on (%s, %s, %s)" % (listed, linked, off),
                  *says(WARN, "plugin is not on", fix=SETUP))
        plugin(True, True)

        record(recipe="f" * 64)
        check("a newer recipe", *says(WARN, "newer recipe", fix=SETUP))
        D.ROOT, root = os.path.join(HOME, "nowhere"), D.ROOT
        check("no recipe in this copy: nothing to compare", *says(PASS, "set up", without=("recipe",)))
        D.ROOT = root
        record(built_at=int(time.time()) - 46 * 86400)
        check("an old image", *says(WARN, "46 days old", fix=SETUP))
        record(built_at=int(time.time()) - 44 * 86400)
        check("44 days is fine", *says(PASS, "set up"))
        record(proto=B.PROTO + 1)
        check("made for another version", *says(WARN, "does not fit this version", fix=SETUP))
        record()

        fake_docker.plan(HOME, {"image": [{"out": "[]", "err": "Error: No such image: x", "code": 1}]})
        check("the image is gone", *says(WARN, "image is missing", fix=SETUP))
        fake_docker.plan(HOME, {"image": [{"out": json.dumps({"Id": img, "Config": {"Labels": {}}})}]})
        check("an image that is not ours", *says(WARN, "does not fit this version"))
        fake_docker.plan(HOME, {"image": [{"err": "cannot connect", "code": 1}]})
        check("docker says something else", *says(WARN, "docker did not answer"))
        fake_docker.plan(HOME, {"ps": [{"err": "boom", "code": 1}]})
        check("...or fails at the list", *says(WARN, "docker did not answer"))
        D.SANDBOX_CALL_S = 1
        fake_docker.plan(HOME, {"image": [{"hang": 30}], "ps": [{"hang": 30}]})
        t = time.monotonic()
        check("docker hangs", *says(WARN, "docker did not answer"))
        check("...one time limit, not two", time.monotonic() - t < 4)
        D.SANDBOX_CALL_S = 5

        two = [{"out": "c" * 64 + "\n" + "d" * 64 + "\n"}]
        fake_docker.plan(HOME, {"ps": two})
        check("containers, dashboard down", *says(WARN, "2 of its containers exist", "cannot tell"))
        real_http = D._http
        for state, want in (("ready", True), ("finished", True), ("failed", True), ("running", False),
                            ("queued", False), ("starting", False), ("waiting", False), ("stopping", False)):
            D._http = lambda url, timeout=3, s=state: (200, json.dumps({"ok": True, "state": s}))
            fake_docker.plan(HOME, {"ps": two})
            if want:
                check("containers while the dashboard says %s: leftovers" % state,
                      *says(WARN, "2 leftover containers", fix="remove-containers"))
            else:
                check("containers while %s: that is the session" % state, *says(PASS, "set up"))
        for body in ((200, "x"), (404, ""), (200, "[]"), (200, '{"state":7}')):
            D._http = lambda url, timeout=3, b=body: b
            check("an answer that says nothing (%r): cannot tell" % (body,), *says(WARN, "cannot tell"))
        D._http = real_http
        D.HOST = {"_sbx_running": lambda: True}
        check("inside the dashboard it asks the session itself", *says(PASS, "set up"))
        D.HOST = {"_sbx_running": lambda: False}
        fake_docker.plan(HOME, {"ps": [{"out": "c" * 64 + "\n"}]})
        check("...one left", *says(WARN, "1 leftover container of"))
        D.HOST = {}
        used = {c["verb"] for c in fake_docker.calls(HOME)}
        check("it only ever read", used == {"image", "ps"}, used)

        fake_docker.plan(HOME)
        fake_docker.forget(HOME)
        engine.mode = "error"
        check("the engine is not well: not our business", *says(PASS, "OrbStack is not running"))
        engine.stop()
        check("OrbStack off", *says(PASS, "set up; OrbStack is not running"))
        check("...and the docker program was not called, so it cannot have started it",
              fake_docker.calls(HOME) == [])
        plugin(True, False)
        check("a half setup is said with OrbStack off too",
              *says(WARN, "OrbStack is not running", "plugin is not on"))
        plugin(True, True)

        D._SBX_MOD, real = None, D.HERE
        D.HERE = os.path.join(HOME, "nowhere")
        check("without its module: cannot be checked, no crash", *says(WARN, "cannot be checked"))
        os.remove(D.SANDBOX_RECORD)
        check("...and not installed is still fine", *says(PASS, "not installed (optional)"))
        D.HERE = real
    finally:
        engine.stop()


# --------------------------------------------------------------------------
def scripts():
    print("the installers")
    for name in ("install.sh", "update.sh", "install-services.sh"):
        s = read(name).lower()
        hit = [w for w in ("sandbox.sh", "buildx", "docker", KEY, "sandbox_box") if w in s]
        check("%s never sets it up, builds it or names its plugin" % name, hit == [], hit)
    P = read("hermes-plugins", "plugin_enable.py")
    check("the plugin helper has no list that names it", KEY not in P)
    for doc in ("README.md", "CLAUDE.md"):
        check("%s gives the setup command and NVIDIA's credit" % doc,
              "tools/sandbox.sh setup" in read(doc) and "NVIDIA" in read(doc) and "Apache-2.0" in read(doc))


def numbers():
    """The numbers the owner reads are the ones the code keeps."""
    print("the numbers in the texts")
    import sandbox_box as X
    page, server, plugin = (read("dashboard", "aux_sandbox.js"), read("dashboard", "aux_sandbox.py"),
                            read("hermes-plugins", "sandbox-computer", "__init__.py"))
    check("the limits under the field", "Up to %d steps or %d minutes." % (X.MAX_STEPS, X.MAX_S // 60) in page)
    hard = [int(re.search(r"^HARD_S = (\d+)", read("tools", "sandbox", "app", f), re.M).group(1)) for f in ("gate.py", "start.py")]
    check("when it should be gone", "should end by itself within %d minutes." % (max(hard) // 60) in page and max(hard) < X.GONE_S, hard)
    check("how long a request waits: page, tool and README", X.ASK_S == 3600 and "It waits for one hour." in page
          and "It waits for one hour on the Mac" in plugin and "waits for one hour" in read("README.md"))
    size = re.search(r"That is about (\d+) MB", read("tools", "sandbox.sh")).group(1)
    check("what setup downloads", "(about %s MB)" % size in server and "about %s MB" % size in read("README.md"), size)


def main():
    trust()
    recorder()
    network()
    doctor()
    scripts()
    numbers()
    print("\nTESTS %d passed %d failed" % (PASSES[0], len(FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    try:
        rc = main()
    finally:
        shutil.rmtree(HOME, ignore_errors=True)
    sys.exit(rc)
