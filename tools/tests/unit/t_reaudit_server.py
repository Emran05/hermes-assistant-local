#!/usr/bin/env python3
"""Re-audit of 2026-12-21, server half.

  * a widget whose provider keeps raising stops showing its old payload after
    an hour (it used to show it for days, with nothing to say so), and an old
    payload that is still shown carries `stale_since`;
  * one Mac has one memory size: the System pop-out reports GiB;
  * /api/models says `starting` while the primary loads, although
    mlx-server.sh deletes the start token the moment it starts, and `paused_at`;
  * a failure is a sentence, never an exception name;
  * a failed brief preview does not read as a brief with nothing in it;
  * a memory fact refused by the credential check is marked `refused`;
  * a source failing by timeout reads the same on every poll;
  * a part that could not be read is named, and "no data yet" (no state.db, no
    graph.json) is told apart from "could not be read";
  * the hub's rss and crypto payloads name what is SET;
  * a 5xx answer carries no exception name.

Real server.py import (the aux chain included), throwaway HOME.  launchctl,
vm_stat, sysctl and the network are stubs; nothing is started.
"""
import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import threading
import time
import types
import urllib.error

SP = os.path.dirname(os.path.abspath(__file__))
ROOT = os.environ.get("HERMES_REPO") or os.path.dirname(os.path.dirname(os.path.dirname(SP)))
HOME = tempfile.mkdtemp(prefix="hermes-reaudit-")
DATA = os.path.join(HOME, ".hermes", "dashboard")
os.makedirs(os.path.join(DATA, "chats"), exist_ok=True)
os.makedirs(os.path.join(HOME, ".hermes", "memories", "people"), exist_ok=True)
json.dump({"master": {"briefings": False, "news": False}},
          open(os.path.join(DATA, "watchtower.json"), "w"))
_s = socket.socket()
_s.bind(("127.0.0.1", 0))
os.environ["HOME"], os.environ["DASH_PORT"] = HOME, str(_s.getsockname()[1])
_s.close()
sys.path.insert(0, os.path.join(ROOT, "dashboard"))
import server                                    # noqa: E402

PASS = FAIL = 0


def ok(name, cond, extra=""):
    global PASS, FAIL
    if cond:
        PASS += 1
        print("  ok   %s" % name)
    else:
        FAIL += 1
        print("  FAIL %s  %s" % (name, str(extra)[:400]))


class Clock:
    """`time` with a clock the suite moves."""
    skew = 0.0

    def __getattr__(self, name):
        return getattr(time, name)

    def time(self):
        return time.time() + self.skew

    def sleep(self, s):
        # instant here; a module's own loop thread must not be made to spin
        if threading.current_thread() is not threading.main_thread():
            time.sleep(s)


class Sub:
    """`subprocess` whose run() is answered by `self.fn(argv)`."""
    def __init__(self, fn):
        self.fn, self.calls = fn, []

    def __getattr__(self, name):
        return getattr(subprocess, name)

    def run(self, argv, **kw):
        self.calls.append(list(argv))
        r = self.fn([os.path.basename(argv[0])] + list(argv[1:]))
        if isinstance(r, Exception):
            raise r
        return r


def proc(out="", rc=0, err=""):
    return types.SimpleNamespace(stdout=out, stderr=err, returncode=rc)


clock = Clock()
server.time = clock


def raiser(e):
    def f(*a, **k):
        raise e
    return f


EXC = re.compile(r"[A-Z]\w*(?:Error|Expired|Exception)\b|Errno|NoneType")

# -- 1. the age limit --------------------------------------------------------
print("1. a failing provider's old payload has an age")
NOW = {"coins": [{"id": "bitcoin", "price": 100.0}]}
net = {"fn": lambda *a, **k: {"bitcoin": {"usd": 100.0, "usd_24h_change": 1}}}
server._http_json = lambda *a, **k: net["fn"](*a, **k)
server.get_settings = lambda: {"coins": ["bitcoin"]}
run = lambda: server._run_provider("crypto", server.w_crypto)   # noqa: E731
first = run()
ok("a good fetch is served as it is", first["coins"][0]["price"] == 100.0
   and "stale_since" not in first, first)
t0 = clock.time()
net["fn"] = raiser(urllib.error.URLError(OSError("no route")))
clock.skew = 40 * 60
mid = run()
ok("40 minutes into an outage: still shown, and it says since when",
   mid.get("coins") and abs(mid.get("stale_since", 0) - t0) <= 2, mid)
ok("...on a copy: the shared payload is not touched",
   "stale_since" not in server._hub_last_good["crypto"][1])
clock.skew = 61 * 60
late = run()
ok("past an hour the failure is reported, not the old price",
   "coins" not in late and late.get("error") == "no connection", late)
clock.skew = 2 * 86400
ok("two days later too (was: the two-day-old price)", "coins" not in run(), run())
net["fn"] = lambda *a, **k: {"bitcoin": {"usd": 7.0}}
clock.skew += 86400
back = run()
ok("recovery shows the new figure with no age on it",
   back["coins"][0]["price"] == 7.0 and "stale_since" not in back, back)
bad = {"error": "Could not load it", "quotes": []}
server._run_provider("crypto", lambda: bad)
ok("an {error} answer never becomes the last good payload",
   server._hub_last_good["crypto"][1].get("coins"), server._hub_last_good["crypto"])

# a provider that misses the 3 s budget
server.get_layout = lambda: {"order": ["crypto", "github"]}
server.model_online = lambda: False


class SlowPool:
    def submit(self, *a):
        return types.SimpleNamespace(result=raiser(TimeoutError()))


server._hub_pool = lambda: SlowPool()
run()                                          # its last finished run was good
clock.skew += 5 * 3600
hub = server.hub_data()["widgets"]
ok("a slow provider still shows its old payload, dated",
   hub["crypto"]["data"].get("coins") and hub["crypto"]["data"].get("stale_since"),
   hub["crypto"])
ok("...and `slow` when it never had one", hub["github"]["data"] == {"error": "slow"},
   hub["github"])

# the run before this one failed (a fetch slower than the 3 s budget that then
# times out): every poll says the same, slow or finished
net["fn"] = raiser(TimeoutError("timed out"))
server.WIDGETS["weather"]["provider"], keep_wx = (
    lambda: {"configured": True, "error": "Could not load weather (timed out)"},
    server.WIDGETS["weather"]["provider"])
server.get_layout = lambda: {"order": ["crypto", "weather"]}


class DonePool:
    def submit(self, fn, *a):
        v = fn(*a)
        return types.SimpleNamespace(result=lambda timeout=None: v)


def poll(pool):
    server._hub_pool = lambda: pool
    clock.skew += 600                          # past every back-off
    w = server.hub_data()["widgets"]
    return [w[k]["data"].get("error") for k in ("crypto", "weather")]


seen = [poll(p) for p in (DonePool(), SlowPool(), DonePool(), SlowPool(), SlowPool())]
ok("a source that keeps timing out reads the same on every poll",
   seen == [["timed out", "Could not load weather (timed out)"]] * 5, seen)
net["fn"] = lambda *a, **k: {"bitcoin": {"usd": 9.0}}
server.WIDGETS["weather"]["provider"] = lambda: {"configured": True, "temp": 50}
poll(DonePool())
ok("one good answer ends that: slow is only slow again",
   poll(SlowPool()) == [None, None] and not server._hub_failed, server._hub_failed)
server.WIDGETS["weather"]["provider"] = keep_wx
clock.skew = 0.0

# -- 2. memory in GiB --------------------------------------------------------
print("2. the System pop-out reports the memory on the box")
VM = ("Mach Virtual Memory Statistics: (page size of 16384 bytes)\n"
      "Pages free: 655360.\nPages active: 1310720.\nPages inactive: 655360.\n"
      "Pages wired down: 262144.\nPages occupied by compressor: 65536.\n")


def tools(argv):
    if argv[0] == "vm_stat":
        return proc(VM)
    if argv[0] == "sysctl" and "hw.memsize" in argv:
        return proc("%d\n" % (64 << 30))
    return proc("")


real_sub = server.subprocess
server.subprocess = Sub(tools)
mem = server.expand_system()["mem"]
ok("64 GB, not 69", mem.get("total") == 64, mem)
ok("the parts are in the same unit", (mem.get("active"), mem.get("free"),
   mem.get("wired"), mem.get("compressed")) == (20.0, 20.0, 4.0, 1.0), mem)

# -- 3. starting / paused_at -------------------------------------------------
print("3. /api/models: starting, paused_at")
kick = {"rc": 0}


def launchctl(argv):
    if argv[:2] == ["launchctl", "kickstart"]:
        if kick["rc"] == 0:              # what mlx-server.sh does first
            os.remove(server.MODEL_START_TOKEN)
        return proc(rc=kick["rc"], err="kickstart failed")
    return proc("")


server.subprocess = Sub(launchctl)
server.bg_online = lambda: False
server._mlx_footprint_gb = lambda: 0.0


def models():
    p = server.models_payload()
    return p["starting"], p["paused_at"]


ok("nothing asked it to start: not starting", models() == (False, None), models())
started = server._mlx_start(501)
ok("the server took the start token (as the real one does)",
   started and not os.path.exists(server.MODEL_START_TOKEN))
ok("...and it is still `starting` while it loads", models()[0] is True, models())
clock.skew = 60
ok("a minute in: still starting", models()[0] is True)
clock.skew = 200
ok("past the 180 s window: no longer", models()[0] is False)
clock.skew = 0
with open(server.PAUSE_FILE, "w") as f:
    f.write("x")
os.utime(server.PAUSE_FILE, (1700000000, 1700000000))
ok("paused wins over starting, and says since when", models() == (False, 1700000000),
   models())
os.remove(server.PAUSE_FILE)
with open(server.IDLE_SUSPEND_FILE, "w") as f:
    f.write("1")
ok("asleep wins over starting", models()[0] is False)
os.remove(server.IDLE_SUSPEND_FILE)
kick["rc"] = 1
ok("a start launchd refused is not `starting` (its token is still there)",
   server._mlx_start(501) is False and os.path.exists(server.MODEL_START_TOKEN)
   and models()[0] is False, models())

# -- 4. failures in words ----------------------------------------------------
print("4. a failure is a sentence")
URL = urllib.error.URLError
for e, want in ((TimeoutError("timed out"), "timed out"),
                (URL(TimeoutError("timed out")), "timed out"),
                (URL("timed out"), "timed out"),
                (subprocess.TimeoutExpired("x", 3), "timed out"),
                (URL(OSError(8, "nodename")), "no connection"),
                (ConnectionResetError(54, "reset"), "no connection"),
                (urllib.error.HTTPError("u", 429, "Too Many", {}, None), "not available"),
                (PermissionError(13, "denied"), "not available")):
    ok("%r -> %s" % (e, want), server._fail_why(e) == want, server._fail_why(e))

server.subprocess = Sub(lambda argv: OSError(24, "Too many open files"))
server.apple_apps_enabled = lambda which: True
real_cached, server._cached = server._cached, lambda key, ttl, fn: fn()
boom = raiser(PermissionError(13, "Permission denied"))
server._http_json = raiser(URL(OSError("no route")))
server.get_settings = lambda: {"weather_city": "Paris", "weather_lat": 1.0,
                               "weather_lon": 2.0}
server.get_tasks = server.get_access = server._cu_build = boom
for wid in ("tasks", "reminders", "folders", "claude_usage", "weather",
            "hackernews", "github"):
    d = server.widget_expand(wid)
    said = str(d.get("reason") or d.get("error") or "")
    ok("%s pop-out: %s" % (wid, said), said.startswith("Could not load ")
       and not EXC.search(said) and EXC.search(d.get("detail") or ""), d)
sun = server.widget_expand("clock")["sun"]
ok("clock pop-out: %s" % sun.get("reason"),
   sun.get("reason") == "Could not load sun times (no connection)", sun)
tile = server.w_claude_usage()
ok("the Claude Code Usage tile says it in words",
   tile["reason"] == "Could not load Claude Code usage", tile)
w = server.weather()
ok("weather tile: %s" % w.get("error"),
   w.get("error") == "Could not load weather (no connection)", w)
server.get_settings = lambda: {"weather_city": "Paris"}
d = server.widget_expand("weather")
ok("a city that is set but not located is not `Set a city…`, and says why",
   d.get("error") == "Could not look up the city (no connection)"
   and "URLError" in d.get("detail", ""), d)
server._http_json, keep_http = (lambda *a, **k: {"results": []}), server._http_json
d, tile = server.widget_expand("weather"), server.weather()
ok("a mistyped city: the pop-out says what the tile says",
   d.get("error") == tile.get("error") == "city 'Paris' not found", (d, tile))
server._http_json = keep_http
r = server.w_reminders()
ok("reminders tile: a failure has a reason and is not a missing grant",
   r.get("reason") == "Could not load reminders" and "grant" not in r, r)
server.subprocess = Sub(lambda argv: subprocess.TimeoutExpired("osascript", 8))
r = server.w_reminders()
ok("...a timeout names the right pane, and is not `grant` either",
   "Automation" in (r.get("reason") or "") and "grant" not in r, r)
x = server.widget_expand("reminders")
ok("...and the pop-out answers the same, so it offers Retry",
   x.get("reason") == r["reason"] and "grant" not in x and x.get("detail"), x)
server.subprocess = real_sub
server._framing_clusters = server._trends_rising = server._trends_load = boom
for fn, want in ((server.w_framing, "Every Lens"), (server.expand_framing, "Every Lens"),
                 (server.w_trends, "Trend Radar"), (server.expand_trends, "Trend Radar")):
    d = fn()
    ok("%s: %s" % (fn.__name__, d.get("error")), d.get("error") == "Could not load " + want
       and "PermissionError" in d.get("detail", ""), d)

# -- 5. the brief preview ----------------------------------------------------
print("5. a brief preview that could not be built")
server._brief_compose = raiser(KeyError("day"))
server._midday_compose = raiser(KeyError("day"))
ctx = types.SimpleNamespace(q1=lambda k, d=None: d, body={})
j = server.brief_preview_handler(ctx)
ok("ok is false, with a plain error",
   j.get("ok") is False and j.get("error") == "not available", j)
ok("no section reads as an empty one", len(j["sections"]) == 6
   and all(s["note"] == "could not be built" for s in j["sections"].values()), j)
j = server.brief_preview_handler(types.SimpleNamespace(q1=lambda k, d=None: "midday"))
ok("midday the same", j.get("ok") is False and j["error"] == "not available", j)

# -- 6. a refused memory fact ------------------------------------------------
print("6. refused memory facts are marked")


def answer(fn, body):
    r = fn(types.SimpleNamespace(body=body, q1=lambda k, d=None: d))
    return r if isinstance(r, tuple) else (r, 200)


SECRET = "my password is " + "Summer2026!"
add = server._ml_facts_post
d, st = answer(add, {"text": SECRET, "origin": "card"})
ok("a credential: 400, refused, wording unchanged", st == 400 and d.get("refused") is True
   and d["error"] == "that looks like a credential — not storing it", (st, d))
d, st = answer(add, {"text": "  "})
ok("an empty text is not `refused`", st == 400 and "refused" not in d, (st, d))
d, st = answer(add, {"text": "Prefers tea in the morning", "origin": "card"})
ok("a plain fact is stored", st == 200 and d.get("ok") and "refused" not in d, (st, d))
fid = d["fact"]["id"]
d, st = answer(server._ml_facts_update, {"id": fid, "text": SECRET, "origin": "card"})
ok("an edit into a credential is marked too", st == 400 and d.get("refused") is True, (st, d))
keep, server._ml_scrubber = server._ml_scrubber, lambda: (None, None)
d, st = answer(add, {"text": "Prefers tea", "origin": "card"})
ok("the check that could not run: 503, refused", st == 503 and d.get("refused") is True
   and "scrubber unavailable" in d["error"], (st, d))
server._ml_scrubber = keep
server._ml_conn = raiser(OSError(28, "No space left"))
d, st = answer(add, {"text": "Prefers tea", "origin": "card"})
ok("a disk error is not `refused` (the card keeps the text)",
   st == 500 and "refused" not in d, (st, d))

# -- 7. nothing yet is not a failure, and a failure is not zero ---------------
print("7. no data yet / could not be read / a real answer")
import sqlite3                                   # noqa: E402

server._cached = real_cached
DB = server.STATE_DB
if os.path.exists(DB):
    os.remove(DB)
drill = lambda: server._mdr_route(types.SimpleNamespace(    # noqa: E731
    q1=lambda k, d=None: "30"))


def fresh():
    server._widget_cache.clear()
    return server.mind_extra(), drill(), server.capabilities()


mx, dr, cap = fresh()
ok("no state.db: mind_extra says no_state, not an error",
   mx.get("no_state") is True and "error" not in mx and mx["model_mix"] == [], mx)
ok("...the 30-day route too, with its empty window",
   dr.get("no_state") is True and not [k for k in dr if "error" in k]
   and len(dr["tokens_by_day"]) == 30 and dr["totals"]["sessions"] == 0, dr)
ok("...and /api/capabilities read everything there was",
   cap["failed"] == [] and cap["insights"]["sessions"] == 0, cap["failed"])
os.makedirs(os.path.dirname(DB), exist_ok=True)
with open(DB, "wb") as f:
    f.write(b"this is not a database, and it is long enough to be read as one" * 40)
mx, dr, cap = fresh()
ok("an unreadable state.db: each part says so, and it is not no_state",
   mx.get("tokens_error") and mx.get("model_mix_error") and mx.get("skill_usage_error")
   and dr.get("tokens_error") and dr.get("model_mix_error")
   and "no_state" not in mx and "no_state" not in dr, (mx, dr))
ok("/api/capabilities names the part whose zeros are not counts",
   cap["failed"] == ["insights"] and cap["insights"]["sessions"] == 0
   and "items" in cap["skills"], cap["failed"])
os.remove(DB)
con = sqlite3.connect(DB)
con.executescript("CREATE TABLE sessions(id, source, model, started_at, message_count,"
                  "tool_call_count, input_tokens, output_tokens);"
                  "CREATE TABLE messages(id, session_id, role, content, tool_calls,"
                  "tool_name, timestamp);")
con.execute("INSERT INTO sessions VALUES('a','hub','m/Q-4bit',?,2,1,10,5)", (time.time(),))
con.commit()
con.close()
mx, dr = server.mind_extra(), drill()             # no cache clear: this is Retry
ok("Retry after the repair reads the new answer at once",
   mx["model_mix"] == [{"name": "Q", "sessions": 1}] and "tokens_error" not in mx
   and dr["totals"]["tokens"] == 15 and "tokens_error" not in dr, (mx, dr["totals"]))
ok("...and that good answer is kept", drill() is dr and server.mind_extra() is mx)
server.USER_MEM, server.SKILLS_DIR = os.path.join(HOME, "mem.md"), os.path.join(HOME, "sk")
os.makedirs(server.USER_MEM)                      # a folder: open() refuses it
os.makedirs(server.SKILLS_DIR)
os.chmod(server.SKILLS_DIR, 0)
cap = server.capabilities()
os.chmod(server.SKILLS_DIR, 0o700)
ok("skills and memory are named the same way", cap["failed"] == ["skills", "memory"]
   and cap["insights"]["sessions"] == 1, cap["failed"])

G = os.path.join(HOME, "graph.json")
server._gfy_graph_path = lambda: G
gctx = types.SimpleNamespace(query={"q": ["x"]})
both = lambda: (server._gfy_stats(gctx), server._gfy_query(gctx))  # noqa: E731
ok("no graph.json: available:false, nothing else",
   all(d["available"] is False and "unreadable" not in d for d in both()), both())
for bad_text in ("{ cut off", "[]"):
    with open(G, "w") as f:
        f.write(bad_text)
    ok("a graph.json that holds %r is `unreadable`" % bad_text,
       all(d["ok"] is False and d.get("unreadable") is True and d.get("error")
           for d in both()), both())
with open(G, "w") as f:
    json.dump({"nodes": [{"id": "x", "label": "x"}], "links": []}, f)
ok("a good one is read", both()[0]["nodes"] == 1 and both()[1]["count"] == 1, both())

# -- 8. what is set ----------------------------------------------------------
print("8. the hub payload names what is set")
FEEDS = ["https://feeds.arstechnica.com/a", "https://www.theverge.com/rss",
         "https://me:tok@news.example.org:8443/x?key=1", "nonsense"]
server.get_settings = lambda: {"rss_feeds": FEEDS, "coins": ["bitcoin", "bitcion"]}
ITEM = "<item><title>t%d</title><link>https://a.example/%d</link></item>"
server._http_text = lambda url, **k: "<rss>%s</rss>" % "".join(
    ITEM % (i, i) for i in range(20)) if "arstechnica" in url else raiser(OSError(1))()
HOSTS = ["arstechnica.com", "theverge.com", "news.example.org", "unreadable address"]
server._widget_cache.clear()
d = server.w_rss()
ok("feeds: every feed that is set, in order, also those with no story on the tile",
   d["feeds"] == HOSTS and {i["source"] for i in d["items"]} == {"arstechnica.com"}, d["feeds"])
ok("...and no login or key from the address", "tok" not in json.dumps(d))
ok("...in the cached payload itself (its identity dates it)", server.w_rss() is d)
server._http_text = raiser(OSError(1))
server._widget_cache.clear()
server._widget_cache_good.clear()
d = server.w_rss()
ok("...also when no feed answered", d["feeds"] == HOSTS and d["error"], d)
server._http_json = lambda *a, **k: {"bitcoin": {"usd": 100.0, "usd_24h_change": 1}}
d = server.w_crypto()["coins"]
ok("coins: every id that is set; one with no price has none",
   d == [{"id": "bitcoin", "price": 100.0, "pct": 1},
         {"id": "bitcion", "price": None, "pct": None}], d)

# -- 9. a 5xx answer in words ------------------------------------------------
print("9. no exception name in a 5xx answer")
P5 = server.Handler._plain_5xx
for t, want in (("OSError: [Errno 28] No space left on device", "not available"),
                ("internal: KeyError", "not available"),
                ("could not save: OSError", "could not save"),
                ("tool budget could not be read — PermissionError: [Errno 13] x: '/Users/me/c'",
                 "tool budget could not be read"),
                ("could not reach it (URLError)", "could not reach it (no connection)"),
                ("TimeoutExpired: Command '['x']' timed out after 5 seconds", "timed out"),
                ("URLError: <urlopen error timed out>", "timed out"),
                ("the credential check failed (KeyError) — nothing stored",
                 "the credential check failed — nothing stored"),
                ("x.py could not be loaded (TimeoutError: slow), so config.yaml "
                 "was not edited", "x.py could not be loaded (timed out), so "
                 "config.yaml was not edited")):
    d = P5({"ok": False, "error": t})
    ok("%s -> %s" % (t[:44], d["error"]), d["error"] == want and d["detail"] == t, d)
for t in ("watchtower.json is unreadable; nothing was saved", "Error: try again",
          "internal: list indices must be integers"):
    ok("left alone: " + t, P5({"error": t}) == {"error": t}, P5({"error": t}))
import http.client                               # noqa: E402
from http.server import ThreadingHTTPServer      # noqa: E402
server.register_get("/api/t_returns", lambda c: (
    {"ok": False, "reason": "PermissionError: [Errno 13] denied"}, 500))
server.register_get("/api/t_raises", raiser(KeyError("day")))
server.register_get("/api/github/t", lambda c: ({"error": "internal: KeyError"}, 500))
srv = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()


def get(path):
    c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=10)
    c.request("GET", path, headers={"Host": "127.0.0.1:%s" % os.environ["DASH_PORT"]})
    r = c.getresponse()
    return r.status, json.loads(r.read())


st, d = get("/api/t_returns")
ok("over HTTP, returned", st == 500 and d["reason"] == "not available"
   and "PermissionError" in d["detail"], (st, d))
for mod, path in (("_tb_payload", "/api/tool/budget"), ("_pb_payload", "/api/prompt/budget"),
                  ("_cx_compression_payload", "/api/context/compression")):
    setattr(server, mod, raiser(PermissionError(13, "denied")))
    st, d = get(path)
    ok("%s sends the cause alone (the card says what failed)" % path,
       st == 500 and d["error"] == "not available" and "PermissionError" in d["detail"], (st, d))
st, d = get("/api/t_raises")
ok("over HTTP, raised", st == 500 and d["error"] == "not available"
   and d["detail"] == "KeyError: 'day'", (st, d))
ok("the GitHub routes keep their own wording", get("/api/github/t")[1]
   == {"error": "internal: KeyError"})
srv.shutdown()

# a market phase from the trading-period epochs
now = time.time()
P = lambda a, b: {"start": now + a, "end": now + b}            # noqa: E731
ph = server._market_phase
ok("market phase: regular / pre / post / closed / unknown",
   [ph({"currentTradingPeriod": {"regular": P(-1, 9)}}),
    ph({"currentTradingPeriod": {"regular": P(5, 9), "pre": P(-1, 5)}}),
    ph({"currentTradingPeriod": {"regular": P(-9, -5), "post": P(-5, 5)}}),
    ph({"currentTradingPeriod": {"regular": P(-9, -5)}}), ph({})]
   == ["REGULAR", "PRE", "POST", "CLOSED", None])

print()
print("TESTS %d passed %d failed" % (PASS, FAIL))
sys.stdout.flush()
os._exit(1 if FAIL else 0)
