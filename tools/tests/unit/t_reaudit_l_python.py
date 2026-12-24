#!/usr/bin/env python3
"""Re-audit of 2026-12-21, last server-side round.

  * first-run setup keeps the prompt budget module's own refusal (it names the
    config.yaml line and says nothing was written); any other exception is
    still plain words;
  * a saved setting forgets how each widget failed under the OLD setting, so a
    slow first fetch reads "still loading" and not the failure just corrected;
  * a failed model download gives the owner a sentence, and keeps the raw end
    of the child's output in `detail`.

Real server.py import (the aux chain included), throwaway HOME, real HTTP on a
loopback port of our own.  The download child is a python that prints what
huggingface_hub really prints (captured from 1.x against a loopback endpoint);
nothing is fetched and no service is touched.
"""
import io
import json
import os
import socket
import sys
import tempfile
import threading
import time
import types
import urllib.error
import urllib.request

SP = os.path.dirname(os.path.abspath(__file__))
ROOT = os.environ.get("HERMES_REPO") or os.path.dirname(os.path.dirname(os.path.dirname(SP)))
HOME = tempfile.mkdtemp(prefix="hermes-l-python-")
DATA = os.path.join(HOME, ".hermes", "dashboard")
os.makedirs(os.path.join(DATA, "chats"), exist_ok=True)
json.dump({"master": {"briefings": False, "news": False}},
          open(os.path.join(DATA, "watchtower.json"), "w"))
_s = socket.socket()
_s.bind(("127.0.0.1", 0))
PORT = _s.getsockname()[1]
_s.close()
os.environ["HOME"], os.environ["DASH_PORT"] = HOME, str(PORT)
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
        print("  FAIL %s  %s" % (name, str(extra)[:500]))


srv = server.ThreadingHTTPServer(("127.0.0.1", PORT), server.Handler)
srv.daemon_threads = True
threading.Thread(target=srv.serve_forever, daemon=True).start()


def post(path, body):
    req = urllib.request.Request("http://127.0.0.1:%d%s" % (PORT, path),
                                 json.dumps(body).encode(),
                                 {"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


# -- 1. the prompt budget's own sentence --------------------------------------
print("1. first-run setup: why the prompt budget was not saved")
CFG = os.path.join(HOME, ".hermes", "config.yaml")
for form, src, line in (("flow style", "platform_toolsets: {cli: [a]}\n", 1),
                        ("a TAB", "model:\n  default: x\nplatform_toolsets:\n\tcli:\n", 4)):
    with open(CFG, "w") as f:
        f.write(src)
    st, d = post("/api/onboarding/apply", {"prompt_budget": "lean"})
    e = "".join(d.get("errors") or [])
    ok("%s: the line is named and nothing was written" % form,
       e.startswith("prompt_budget: config.yaml line %d uses a form" % line)
       and "nothing was written" in e and "ConfigEditError" not in e, (st, d))
    ok("...config.yaml is untouched", open(CFG).read() == src)
    st2, d2 = post("/api/prompt/budget", {"profile": "lean"})
    ok("...the same sentence the prompt budget card shows",
       st2 == 409 and e == "prompt_budget: " + d2["error"], (st2, d2.get("error")))

keep = server.set_prompt_budget_profile


def boom(exc):
    def f(*a, **k):
        raise exc
    return f


for exc, want in ((PermissionError(13, "Permission denied", CFG), "not available"),
                  (TimeoutError("another process is still writing"), "timed out"),
                  (RecursionError("maximum recursion depth"), "not available"),
                  (KeyError("cli"), "not available")):
    server.set_prompt_budget_profile = boom(exc)
    st, d = post("/api/onboarding/apply", {"prompt_budget": "lean"})
    ok("%s is still plain words" % type(exc).__name__,
       d.get("errors") == ["prompt_budget: " + want], d)
server.set_prompt_budget_profile = keep

# -- 2. a corrected setting ---------------------------------------------------
print("2. saving settings forgets the failures of the old ones")
server.get_layout = lambda: {"order": ["weather"]}
server.model_online = lambda: False
GEO = {"fn": None}
server._http_json = lambda url, *a, **k: GEO["fn"](url)


class Done:
    def submit(self, fn, *a):
        v = fn(*a)
        return types.SimpleNamespace(result=lambda timeout=None: v)


class Slow:
    def submit(self, *a):
        return types.SimpleNamespace(result=boom(TimeoutError()))


def tile(pool):
    server._hub_pool = lambda: pool
    return server.hub_data()["widgets"]["weather"]["data"]


def wrong_city():
    """The owner's typo, fetched once: the failure the tile is showing."""
    GEO["fn"] = lambda url: {"results": []}
    st, d = post("/api/settings", {"weather_city": "Pariss"})
    return st == 200 and tile(Done()).get("error") == "city 'Pariss' not found"


ok("the typo is reported, also while the next fetch is slow", wrong_city()
   and tile(Slow()).get("error") == "city 'Pariss' not found", server._hub_failed)
st, d = post("/api/settings", {"weather_city": "Paris"})
ok("POST /api/settings: a slow first fetch is loading, not the old failure",
   st == 200 and tile(Slow()) == {"error": "slow"}, tile(Slow()))
wrong_city()
snap = server.snapshot_build()
snap["dashboard"]["settings"] = {"coins": ["ethereum"]}
st, d = post("/api/config/import", {"dry_run": False, "sections": ["settings"],
                                    "snapshot": snap})
ok("...and so does a config restore", st == 200 and d.get("ok")
   and server.get_settings().get("coins") == ["ethereum"]
   and tile(Slow()) == {"error": "slow"}, (st, d, tile(Slow())))
ok("a failure under the new settings is remembered again",
   "not found" in tile(Done()).get("error", "")
   and tile(Slow()).get("error") == "city 'Pariss' not found", server._hub_failed)


def raise_while_saved():
    """A provider that fails; the owner's save lands in the same instant."""
    raise ConnectionError("down")


class Racy(dict):                    # the save's clear() right after the store
    def __setitem__(self, k, v):
        dict.__setitem__(self, k, v)
        self.clear()


keep, server._hub_failed = server._hub_failed, Racy()
ok("a save in the middle of a failing run does not break that run",
   server._run_provider("nope", raise_while_saved).get("error") == "no connection")
server._hub_failed = keep

# -- 3. a failed download -----------------------------------------------------
print("3. a failed model download: a sentence, the raw text beside it")
MID = "mlx-community/Qwen3.5-9B-4bit"
HEAD = """Fetching 9 files:  11%%|x| 1/9\rTraceback (most recent call last):
  File "/Users/me/x/_http.py", line 824, in hf_raise_for_status
    raise HfHubHTTPError(timeout=timed_out, ConnectionError=503 Server)  # %s
"""
GOT = "huggingface_hub.errors.LocalEntryNotFoundError: Got: "
TAIL = """
An error happened while trying to locate the files on the Hub, and we cannot find the
appropriate snapshot folder for the specified revision on the local disk. Please check
your internet connection and try again.
"""
SAID = [
    (GOT + "ConnectError: [Errno 61] Connection refused" + TAIL, "no connection"),
    (GOT + "HfHubHTTPError: Server error '503 Service Unavailable' for url 'https://h'"
     + TAIL, "Hugging Face is not available"),
    (GOT + "HfHubHTTPError: 429 Too Many Requests for url: https://h." + TAIL,
     "Hugging Face is not available"),
    (GOT + "ReadTimeout: The read operation timed out" + TAIL, "timed out"),
    ("requests.exceptions.ConnectionError: HTTPSConnectionPool(host='h', port=443)",
     "no connection"),
    ("httpx.RemoteProtocolError: Server disconnected without sending a response.",
     "no connection"),
    ("huggingface_hub.errors.RepositoryNotFoundError: 401 Client Error.\n\nRepository "
     "Not Found for url: https://h", "not found on Hugging Face"),
    ("huggingface_hub.errors.GatedRepoError: 403 Client Error.\n\nCannot access gated "
     "repo", "Hugging Face refused access"),
    ("OSError: [Errno 28] No space left on device: '/Users/me/x'", "not enough free disk"),
    ("ValueError: something of its own", ""),
]
server._hf_python = lambda: sys.executable
server._disk_free_gb = lambda path=None: 4000.0
server.bg_online = lambda: False
server.DL_POLL_S = 0.05
real_popen = server.subprocess.Popen
child = {"code": ""}


class Sub:
    def __getattr__(self, name):
        return getattr(real_sub, name)

    def Popen(self, argv, **kw):
        kw["env"] = dict(os.environ)
        return real_popen([sys.executable, "-c", child["code"]], **kw)


real_sub, server.subprocess = server.subprocess, Sub()


def download(out, rc=1):
    child["code"] = "import sys; sys.stderr.write(%r); sys.exit(%d)" % (out, rc)
    st, d = post("/api/models/download", {"id": MID})
    t0 = time.time()
    while server._model_dl.get(MID) == "downloading" and time.time() - t0 < 20:
        time.sleep(0.02)
    with urllib.request.urlopen("http://127.0.0.1:%d/api/models" % PORT, timeout=20) as r:
        rows = json.loads(r.read())["models"]
    return next(m for m in rows if m["id"] == MID)


for text, why in SAID:
    row = download(HEAD % why + text)
    ok("%s -> %s" % (text.split(":")[0].split(".")[-1], why or "no cause named"),
       row["download_error"] == MID + ": the download stopped"
       + (" (%s)" % why if why else ""), row["download_error"])
    ok("...the raw end of the output is in `detail`",
       row["detail"].endswith(" ".join(text.split())[-100:]), row["detail"])
row = download("", 7)
ok("a child that said nothing: the exit code is in `detail`",
   row["download_error"] == MID + ": the download stopped"
   and row["detail"] == MID + ": exit 7", row)
ok("setup's pending pick reads the same sentence",
   server._onb_dl_error(MID) == row["download_error"], server._onb_dl_error(MID))
row = download("", 0)
ok("a pull that ends well but is incomplete keeps its own sentence, and no old detail",
   "still incomplete" in row["download_error"] and row["detail"] is None, row)
keep, server._dl_run = server._dl_run, boom(OSError(24, "Too many open files"))
row = download("")
ok("a crash of our own thread: a sentence, the exception in `detail`",
   row["download_error"] == "the download stopped"
   and row["detail"] == "OSError: [Errno 24] Too many open files", row)
server._dl_run = keep
keep, server._hf_python = server._hf_python, lambda: None
row = download("")
ok("no interpreter: its own reason, not the last run's detail",
   "no interpreter" in row["download_error"] and row["detail"] is None, row)
server._hf_python = keep
srv.shutdown()

# the owner reads plain words; the exception still reaches dashboard.log
print("the log keeps the cause")


def logged(fn):
    keep, sys.stderr = sys.stderr, io.StringIO()
    try:
        out = fn()
        return out, sys.stderr.getvalue()
    finally:
        sys.stderr = keep


keep, server.HERMES = server.HERMES, "/nonexistent/hermes"
out, log = logged(lambda: server._set_hermes_default_model("a/b"))
server.HERMES = keep
ok("a model switch that could not run hermes", out == (False, "not available")
   and "FileNotFoundError" in log and log.count("\n") == 1, (out, log))
h = types.SimpleNamespace(command="POST", _log_text=server.Handler._log_text)
_, log = logged(lambda: server.Handler._log_route_5xx(
    h, "/api/x", 500, {"error": "could not update the model list", "detail": "PermissionError: a\nb"}))
ok("a route's 5xx: the sentence, then its detail on the same line",
   log == "[route] POST /api/x failed: HTTP 500: could not update the model list (PermissionError: a b)\n", log)
_, log = logged(lambda: server.Handler._log_route_5xx(h, "/api/x", 502, {"error": "no lane"}))
ok("...and none when there is no detail", log == "[route] POST /api/x failed: HTTP 502: no lane\n", log)
keep, server.claude_think = server.claude_think, boom(KeyError("model_alias"))
job = {"done": True}
_, log = logged(lambda: server._ar_think_thread(job, "s", "q", "quick", "r", 3))
server.claude_think = keep
ok("Claude's parallel answer: the job says plain words, the log the exception",
   job["deep"]["error"] == "not available" and "KeyError: 'model_alias'" in log, (job, log))
keep = server._goog_status_compute, server._goog_calendar_events
server._goog_status_compute = lambda *a, **k: {"connected": True}
server._goog_calendar_events = lambda *a, **k: {
    "available": False, "reason": "Could not load Google Calendar", "detail": "HTTPError: HTTP Error 403"}
server._last_cal_fail_log[0] = 0.0
text, log = logged(lambda: server.access_preamble("hi"))
server._goog_status_compute, server._goog_calendar_events = keep
ok("Google Calendar: the log has the status, the prompt only the sentence",
   "HTTP Error 403" in log and "403" not in text and "Could not load Google Calendar" in text, log)

keep = server.urllib.request.urlopen, server._goog_ensure_access_token
server.urllib.request.urlopen = boom(ValueError("Invalid header value b'Bearer ya29.FAKE'"))
server._goog_ensure_access_token = lambda *a, **k: "ya29.FAKE"
got = server._goog_calendar_fetch()
server.urllib.request.urlopen, server._goog_ensure_access_token = keep
ok("a calendar failure never carries the access token",
   got["detail"] == "ValueError" and "ya29" not in json.dumps(got), got)

print()
print("TESTS %d passed %d failed" % (PASS, FAIL))
sys.stdout.flush()
os._exit(1 if FAIL else 0)
