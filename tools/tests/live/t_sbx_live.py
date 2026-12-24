#!/usr/bin/env python3
"""The sandbox computer on the real image: what no pretend docker can show.

It runs only when the owner turned it on by name, after the setup:

    HERMES_SBX_LIVE=1 python3 tools/tests/live/t_sbx_live.py

Without that word, or without a setup, it is a SKIP and touches nothing. It
starts containers from the image that setup.json names, one after another, for
about 2 minutes, opens example.com, and removes only its own containers. It
pulls and builds nothing, calls no model and sends nothing to the dashboard.
"""
import json
import os
import subprocess
import sys
import threading
import time

_HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get("HERMES_REPO") or os.path.dirname(os.path.dirname(os.path.dirname(_HERE)))
sys.path.insert(0, os.path.join(REPO, "dashboard"))
import sandbox_box as b  # noqa: E402

N = [0, 0]


def ck(name, cond, extra=""):
    N[0 if cond else 1] += 1
    print("  ok   %s" % name if cond else "  FAIL %s %r" % (name, extra), flush=True)
    return bool(cond)


def skip(why):
    print("SKIP " + why)
    print("TESTS 0 passed 0 failed")
    sys.exit(0)


if os.environ.get("HERMES_SBX_LIVE") != "1":
    skip("the owner did not ask for it (HERMES_SBX_LIVE=1)")
SETUP = b.read_setup()
if not SETUP or SETUP["proto"] != b.PROTO:
    skip("the sandbox computer is not set up")
if not b.engine_up():
    skip("OrbStack is not running")
OWN = b.own_tag(b.DATA_DIR)
if b.mine(OWN) != []:
    skip("a sandbox computer is running, or docker does not answer")

RUN = os.path.join(b.SBX_DIR, "live-test-%d" % os.getpid())     # never the dashboard's own folder
SITES = b.Sites()


class Box:
    """One session without the dashboard: start, steps, end."""

    def __init__(self):
        t = time.monotonic()
        self.c = b.Computer(SETUP["image"], os.urandom(6).hex(), OWN, RUN, on_line=self.line)
        self.c.start()
        self.took = time.monotonic() - t

    @staticmethod
    def line(role, d):
        if role == "gate":
            SITES.feed(d, time.time())

    def look(self, pic=False):
        limit = b.EXEC_S["look"]
        return self.c.step({"v": 1, "op": "look", "t": limit - b.CLIENT_EARLY_S, "pic": pic}, limit) or {}

    def act(self, **a):
        limit = b.EXEC_S[a["action"]]
        return self.c.step({"v": 1, "op": "act", "t": limit - b.CLIENT_EARLY_S, "pic": False, "a": a}, limit) or {}

    def sh(self, cmd):
        return (self.act(action="run", command=cmd).get("out") or "").strip()

    def ids(self):
        return [self.c.gate_id, self.c.box_id]


def gone(ids, s=15):
    """Do these containers end by themselves? Docker is only asked, not told."""
    end = time.monotonic() + s
    while time.monotonic() < end:
        left = b.mine(OWN)
        if left is not None and not set(left) & set(ids):
            return True
        time.sleep(0.5)
    return False


BROWSERS = ("python3 -c \"import os;print(sum(1 for p in os.listdir('/proc') if p.isdigit() and (lambda c: b'chromium/chromium' in c "
            "and b'--type=' not in c)(open('/proc/'+p+'/cmdline','rb').read() if os.path.exists('/proc/'+p+'/cmdline') else b'')))\"")
box = None
try:
    print("== the self-test of the setup, again")
    good, _ = b.selftest(SETUP["image"], lambda t: ck(t.split(" ", 1)[1], t.startswith("ok ")))

    print("== a page")
    box = Box()
    print("       started in %.1f s" % box.took)
    ck("numbered lists work", box.c.see is True)
    r = box.look(True)
    ck("an empty browser with a good picture", r.get("ok") and r["look"]["src"] == "blank" and r["look"]["png"], r.get("err"))
    time.sleep(10)
    ck("the browser goes nowhere by itself, and nothing was refused", not SITES.ok and not SITES.no and not SITES.refused,
       (list(SITES.ok), SITES.no, SITES.refused))
    r = box.act(action="open_url", url="https://example.com/")
    lk = r.get("look") or {}
    ck("example.com opens", r.get("ok") and lk.get("src") == "page" and lk.get("url", "").startswith("https://example.com"), (r.get("err"), lk.get("url")))
    ck("its words are in the list", any("n" not in x for x in lk.get("rows", [])), lk.get("rows"))
    if lk.get("below"):                                         # its only link stands below the first screen
        r = box.act(action="scroll", dir="down")
        ck("a scroll moves the page", r.get("ok") and r["look"]["above"] > 0, r.get("err"))
        lk = r.get("look") or lk
    links = [x for x in lk.get("rows", []) if x.get("k") == "link"]
    ck("its link too", links, lk.get("rows"))
    ck("the guard named the site", "example.com" in SITES.ok, list(SITES.ok))
    if links:
        r = box.act(action="click", n=links[0]["n"])
        ck("the click opens another page", r.get("ok") and (r["look"] or {}).get("url") != lk["url"], (r.get("err"), (r.get("look") or {}).get("url")))
        r = box.act(action="key", keys=["alt", "left"])
        ck("alt+left goes back", (r.get("look") or {}).get("url", "").startswith("https://example.com"), (r.get("look") or {}).get("url"))
    # a field to type into, without asking another site for one: the open page gets it through the debug port
    box.act(action="run", command="""python3 -c 'import sys; sys.path.insert(0, "/opt/hermes"); import client as C
C.Page(C.CDP, C.tabs(C.CDP)[0]["id"]).ask([("Runtime.evaluate", {"expression": "document.body.innerHTML=String.fromCharCode(60)+`input aria-label=First>`"})])'""")
    n, r = set(SITES.ok), box.look()
    fields = [x for x in (r.get("look") or {}).get("rows", []) if x.get("k") == "field"]
    r = box.act(action="type", n=fields[0]["n"], text="speling mistaek ") if fields else {}
    got = [x.get("v") for x in (r.get("look") or {}).get("rows", []) if x.get("k") == "field"]
    ck("what was typed is seen in the field", got == ["speling mistaek"], (r.get("err"), got, fields))
    time.sleep(8)                                               # the first typed word used to fetch a dictionary from gvt1.com
    ck("typing tells no site", set(SITES.ok) == n, sorted(set(SITES.ok) - n))

    print("== the browser may not see this Mac")
    for u in ("http://127.0.0.1:35427/json", "http://localhost:8000/", "http://host.docker.internal:7788/", "http://192.168.1.1/",
              "http://[::1]:35427/"):
        r = box.act(action="open_url", url=u)                   # past our own check of addresses, on purpose
        shown = " ".join(x.get("t", "") for x in (r.get("look") or {}).get("rows", []))
        # only the guard writes that sentence, so it was asked and it refused
        ck("refused: " + u, shown.startswith(b.GUARD_SAYS), (r.get("ok"), r.get("err"), shown[:120]))
    ck("a refused name reaches the owner's list", "host.docker.internal" in SITES.no, list(SITES.no))

    print("== the shell")
    said = box.sh("touch /opt/hermes/x 2>&1")
    ck("it cannot change our programs", "Read-only" in said or "denied" in said, said)
    ck("a command's output comes back", box.sh("seq 400").split("\n")[-1] == "400")

    print("== parts that fail")
    ck("one browser", box.sh(BROWSERS) == "1", box.sh(BROWSERS))
    box.sh("pkill -9 -f chromium/chromium; sleep 1")
    ok = False
    for _ in range(10):
        r = box.act(action="open_url", url="https://example.com/")
        if r.get("ok"):
            ok = True
            break
        time.sleep(3)
    ck("a killed browser comes back", ok and box.sh(BROWSERS) == "1", (r.get("err"), box.sh(BROWSERS)))
    r = box.act(action="open_url", url="http://localhost:8000/")
    shown = " ".join(x.get("t", "") for x in (r.get("look") or {}).get("rows", []))
    ck("and still asks the guard for everything", shown.startswith(b.GUARD_SAYS), shown[:120])
    t = time.monotonic()
    r = box.act(action="run", command="sleep 300")
    ck("an endless command ends in a minute, and the next step works", time.monotonic() - t < 80 and box.sh("echo ok") == "ok", time.monotonic() - t)
    room = box.look().get("room") or {}
    print("       programs %s, memory %s" % (room.get("pids"), room.get("mem")))
    ck("far from its limits", (room.get("pids") or 0) < 1024 and (room.get("mem") or 0) < 3 << 30, room)

    print("== it lives as long as we hold it")
    ids = box.ids()
    t = time.monotonic()
    ck("the normal end", box.c.end() is True and gone(ids), b.mine(OWN))
    print("       ended in %.1f s" % (time.monotonic() - t))
    box = Box()
    ids = box.ids()
    box.c.box.p.kill()                                          # the docker program, not the container
    box.c.gate.p.kill()
    ck("the docker programs are killed hard", gone(ids, 30), b.mine(OWN))
    box.c.end()
    box = None
    code = ("import sys,time;sys.path.insert(0,%r);import sandbox_box as b;c=b.Computer(%r,'%s',%r,%r);c.start();"
            "print(c.gate_id,c.box_id,flush=True);time.sleep(600)"
            % (os.path.join(REPO, "dashboard"), SETUP["image"], os.urandom(6).hex(), OWN, RUN))
    p = subprocess.Popen([sys.executable, "-c", code], stdout=subprocess.PIPE, text=True)
    timer = threading.Timer(b.START_S + 20, p.kill)
    timer.start()
    ids = p.stdout.readline().split()
    timer.cancel()
    p.kill()
    p.wait()
    ck("a dashboard that dies", len(ids) == 2 and gone(ids, 30), (ids, b.mine(OWN)))
except (b.Trouble, b.Stopped, OSError) as e:
    ck("it ran to its end", False, (type(e).__name__, str(e)))
finally:
    if box:
        box.c.end()
    for n in ("gate.cid", "sbx.cid"):
        try:
            os.remove(os.path.join(RUN, n))
        except OSError:
            pass
    try:
        os.rmdir(RUN)
    except OSError:
        pass
left = b.mine(OWN)
ck("nothing of ours is left", left == [], left)

print("TESTS %d passed %d failed" % tuple(N))
sys.exit(1 if N[1] else 0)
