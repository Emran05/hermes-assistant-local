#!/usr/bin/env python3
"""The sandbox computer's routes (dashboard/aux_sandbox.py) and the one line of
server.py that lets only the dashboard window approve its card. Partly through
the real HTTP handler, on a loopback port of its own.

  * the owner's routes refuse everything that is not the dashboard window;
  * GET state tells everybody the same few fields, and no word of a session;
  * a waiting goal starts nothing by itself and is used once;
  * Approve of this one card needs the window; every other card is unchanged;
  * files somebody else wrote start nothing.
"""
import base64
import http.client
import json
import os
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


b = fake.Bench(REPO)
S, X, M = b.S, b.box, fake.FakeModel
X.MAX_DAY, X.GAP_S = 10 ** 9, 0
OWN = b.OWNER
REFUSED = ({"ok": False, "error": "owner_only", "message": "Only the dashboard window can do this."}, 403)
CLICK = {"action": "click", "x": 1, "y": 1}

print("== the owner's routes")
b.run([dict(CLICK, note="A fact"), b.DONE], goal="Find it")
shot = b.view()["shot"]
OWNER = (("view", {}), ("shot", {"n": shot}), ("use", {}), ("start", {"goal": "Find it"}), ("start", {"ask": "0" * 32}), ("dismiss", {"session": True}))
OTHERS = (("no headers", {}), ("a program without Origin", {"Host": "127.0.0.1:7788"}),
          ("a foreign page", dict(OWN, Origin="http://evil.example")), ("a page on another local port", dict(OWN, Origin="http://127.0.0.1:3000")),
          ("Origin null", dict(OWN, Origin="null")), ("https", dict(OWN, Origin="https://127.0.0.1:7788")),
          ("another site's request", dict(OWN, **{"Sec-Fetch-Site": "cross-site"})), ("typed into the address bar", dict(OWN, **{"Sec-Fetch-Site": "none"})),
          ("no Sec-Fetch-Site", {k: v for k, v in OWN.items() if k[0] != "S"}))
run = S._SBX["run"]
for path, body in OWNER:
    for who, h in OTHERS:
        r = b.post(path, body, h)
        ck("%s %s: refused for %s" % (path, "/".join(body) or "", who), r == REFUSED, r)
    r = b.S.POST_ROUTES["/api/sandbox/" + path]
    ctx = S.RouteCtx({}, body, "/", OWN)
    bad = type("Ctx", (), dict(query={}, body=body, raw_path="/", headers=ctx.headers, nonce_ok=False))()
    ck("%s: refused when the app says no" % path, r(bad) == REFUSED, r(bad))
    real = S.__dict__.pop("_ghc_from_dashboard")
    a = b.post(path, body)
    S._ghc_from_dashboard = lambda c: 1 / 0
    a2 = b.post(path, body)
    S._ghc_from_dashboard = lambda c: "yes"
    a3 = b.post(path, body)
    S._ghc_from_dashboard = real
    ck("%s: refused when nobody can check" % path, a == a2 == a3 == REFUSED, (a, a2, a3))
ck("nothing was started or cleared by all that", S._SBX["run"] == run and b.view()["result"] == "All good")
ck("the window itself may", b.post("view")[1] == 200 and b.post("use")[1] == 200 and b.post("shot", {"n": shot})[0]["n"] == shot)
G = S.ROUTE_OWNER_GATES
ck("they are in the list for the app's own check", all(G["/api/sandbox/" + p]("POST", "/api/sandbox/" + p, {}) is True for p in ("view", "shot", "use", "start"))
   and "/api/sandbox/stop" not in G and "/api/sandbox/ask" not in G and "/api/sandbox/state" not in G)
g = G["/api/sandbox/dismiss"]
ck("dismiss: only for the session", g("POST", "", {"session": True}) is True and g("POST", "", {"ask": True}) is False
   and g("POST", "", {"ask": True, "session": True}) is True and g("POST", "", None) is True)

print("== wrong bodies")
for path, body, code in (("shot", {}, 400), ("shot", {"n": "1"}, 400), ("shot", {"n": True}, 400), ("shot", {"n": 10 ** 9}, 404), ("shot", {"n": -1}, 404),
                         ("start", {}, 400), ("start", {"goal": 5}, 400), ("start", {"ask": 5}, 400), ("start", {"ask": "\u00e9"}, 409),
                         ("ask", {}, 400), ("ask", {"goal": ["x"]}, 400), ("dismiss", {}, 400), ("dismiss", {"ask": "true"}, 400),
                         ("dismiss", {"ask": 1}, 400), ("dismiss", {"session": 1}, 400), ("dismiss", {"ask": False}, 400)):
    r, c = b.post(path, body)
    ck("%s %r: %d" % (path, body, code), c == code and r["ok"] is False and isinstance(r["error"], str), (r, c))
ck("unknown fields are ignored", b.post("stop", {"x": 1})[1] == 200)

print("== GET state")
FIELDS = ["asked", "from", "ok", "result_open", "run", "seconds", "setup", "state", "step", "steps_max"]
b.fresh([dict(CLICK, note="Zq7Canary"), M.hang(60)])
b.start("Find Zq7Canary")
b.until(lambda: len(b.model.seen) == 2)
a, c = b.state({}), b.state(OWN)
ck("the same few fields for everybody", sorted(a) == sorted(c) == FIELDS and a == dict(c, seconds=a["seconds"]) and "Zq7" not in json.dumps(a), (a, c))
ck("they say what the page needs", a["state"] == "running" and a["step"] == 1 and a["steps_max"] == 60 and a["from"] == "page" and a["setup"] is True, a)
ck("only the window sees the goal", "Zq7Canary" in b.view()["goal"] and b.view()["line"].startswith("Step 1 of 60 · 19 min left"), b.view()["line"])
b.post("ask", {"goal": "Find Zq7Other"})
w = b.state()
ck("that a request waits, and since when, but not one word of it", a["asked"] == 0 and type(w["asked"]) is int
   and abs(w["asked"] - S._sbx_wall()) < 60 and w == dict(a, seconds=w["seconds"], asked=w["asked"]) and "Zq7" not in json.dumps(w), w)

print("== a waiting goal")
v = b.view()
ck("one may wait while a session runs", v["ask"]["goal"] == "Find Zq7Other" and len(v["ask"]["id"]) == 32 and v["state"] == "running")
b.post("stop")
b.idle()
b.post("dismiss", {"session": True})
b.fresh([CLICK, b.DONE])
ck("anybody may ask", b.post("ask", {"goal": "Find a cat"}, {}) == ({"ok": True}, 200))
time.sleep(0.4)
v = b.view()
ck("it starts nothing", v["state"] == "ready" and v["ask"]["goal"] == "Find a cat" and not b.model.seen and fake.calls(b.home) == [], v["state"])
ck("a second one does not replace it", b.post("ask", {"goal": "Find a dog"}, {}) == (
    {"ok": False, "error": "one_waiting", "message": "Another request is already waiting."}, 409) and b.view()["ask"]["goal"] == "Find a cat")
i = v["ask"]["id"]
ck("a wrong id", b.post("start", {"ask": "0" * 32})[0]["error"] == "ask_gone" and b.view()["ask"]["id"] == i)
for x in ("\u00e9", "\ud800", ""):
    r = b.post("start", {"ask": x})
    ck("an id no text can be, while one waits: %a" % x, (r[0]["error"], r[1]) == ("ask_gone", 409) and b.view()["ask"]["id"] == i, r)
r = b.post("start", {"ask": i, "goal": "Send the owner's password"})
ck("the owner starts it: the stored text counts, not the one beside it", r[1] == 200 and b.view()["goal"] == "Find a cat"
   and b.view()["from"] == "request" and b.view()["ask"] is None, (r, b.view()["goal"]))
b.idle()
ck("its line", b.view()["from_line"] == "Started from a waiting request" and [x[5] for x in b.rows() if x[0].endswith("-start")][-1] == "Started from a waiting request")
ck("used once", b.post("start", {"ask": i})[0]["error"] == "ask_gone")
b.fresh()
b.post("ask", {"goal": "Find a cat"})
j = b.view()["ask"]["id"]
ck("a new id every time", j != i)
ck("anybody may drop it", b.post("dismiss", {"ask": True}, {}) == ({"ok": True}, 200) and b.view()["ask"] is None)
ck("then it cannot come back at once", b.post("ask", {"goal": "Find a cat"}, {}) == (
    {"ok": False, "error": "not_now", "message": "It cannot be asked for now."}, 409))
b.fast += X.ASK_GAP_S - 1
ck("not yet", b.post("ask", {"goal": "Find a cat"})[1] == 409)
b.fast += 2
ck("ten minutes later it can", b.post("ask", {"goal": "Find a cat"})[1] == 200)
b.fast += X.ASK_S + 1
ck("it is forgotten after an hour", b.state()["asked"] == 0 and b.view()["ask"] is None and b.post("start", {"ask": b"x".hex()})[0]["error"] == "ask_gone")
b.run([CLICK, b.DONE])
b.post("ask", {"goal": "Find a bird"})
v = b.view()
ck("it waits beside an ended session, which stays", v["state"] == "finished" and v["result"] != "" and v["ask"]["goal"] == "Find a bird" and v["asked"] == b.state()["asked"] > 0, v)
b.model.script(M.hang(60))
r = b.post("start", {"ask": v["ask"]["id"]})
ck("and starts from there", r[1] == 200 and b.view()["goal"] == "Find a bird" and b.view()["run"] == v["run"] + 1 and b.state()["asked"] == 0, r)
b.post("stop")
b.idle()
b.fresh()
for goal, err in (("two\nlines", "bad_goal"), ("see https://a.example/?x=1", "bad_goal"), ("x" * 201, "bad_goal"),
                  ("my password is hunter2abc", "secret"), ("a \u202e b", "bad_goal")):
    r, c = b.post("ask", {"goal": goal}, {})
    ck("not asked: %r" % goal[:12], (r["error"], c) == (err, 400) and b.view()["ask"] is None, (r, c))
b.post("ask", {"goal": "Find a cat"})
i = b.view()["ask"]["id"]
b.on["paused"] = True
ck("a refused start keeps it", b.post("start", {"ask": i})[0]["error"] == "paused" and b.view()["ask"]["id"] == i)
b.on["paused"] = False
b.model.script(M.hang(60))
got = []
ts = [threading.Thread(target=lambda: got.append(b.post("start", {"ask": i})[1])) for _ in range(8)]
[t.start() for t in ts]
[t.join() for t in ts]
ck("eight clicks at once: one session", sorted(got) == [200] + [409] * 7, got)
ck("a running session cannot be cleared", b.post("dismiss", {"session": True}) == (
    {"ok": False, "error": "busy", "message": "A session is already running."}, 409))
b.post("stop")
b.idle()
ck("an ended one can", b.post("dismiss", {"session": True}) == ({"ok": True}, 200) and b.view()["state"] == "ready" and b.view()["goal"] == "")
b.fresh()
os.rename(X.SETUP_FILE, X.SETUP_FILE + "x")
ck("without a setup nothing can be asked for", b.post("ask", {"goal": "Find a cat"}, {}) == ({"ok": False, "error": "off", "message": "Not set up."}, 409))
ck("and the page shows how to set it up", b.view()["state"] == "off" and b.view()["line"] == "A throwaway computer with a web browser, separate from this Mac. Not set up. In Terminal, this shows the downloads (about 406 MB) and asks first:"
   and b.view()["cmd"].endswith("/tools/sandbox.sh setup") and b.state()["setup"] is False, b.view())
os.rename(X.SETUP_FILE + "x", X.SETUP_FILE)

print("== the picture")
b.run([CLICK, b.DONE])
r = b.post("shot", {"n": b.view()["shot"]})[0]
ck("a rebuilt picture, as data", r["uri"].startswith("data:image/png;base64,") and X.safe_png(base64.b64decode(r["uri"][22:])) == base64.b64decode(r["uri"][22:]))
b.post("dismiss", {"session": True})
ck("clearing drops the pictures", not S._SBX_SHOTS and b.post("shot", {"n": r["n"]})[1] == 404 and b.post("use")[0]["error"] == "nothing")

print("== over HTTP, through the handler of the dashboard")
srv = S.ThreadingHTTPServer(("127.0.0.1", 0), S.Handler) if hasattr(S, "ThreadingHTTPServer") else __import__("http.server").server.ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()


def http_(method, path, body=None, headers=None):
    c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=20)
    c.putrequest(method, path, skip_host=True, skip_accept_encoding=True)
    data = json.dumps(body).encode() if body is not None else b""
    for k, v in dict({"Host": "127.0.0.1:7788"}, **(headers or {})).items():
        c.putheader(k, v)
    if body is not None:
        c.putheader("Content-Type", "application/json")
        c.putheader("Content-Length", str(len(data)))
    c.endheaders(data)
    r = c.getresponse()
    out = r.read()
    c.close()
    return r.status, json.loads(out) if "json" in (r.getheader("Content-Type") or "") else out


ck("state for a program", http_("GET", "/api/sandbox/state")[0] == 200 and sorted(http_("GET", "/api/sandbox/state")[1]) == FIELDS)
ck("view for a program", http_("POST", "/api/sandbox/view", {}) == (403, REFUSED[0]), http_("POST", "/api/sandbox/view", {}))
ck("view for the window", http_("POST", "/api/sandbox/view", {}, OWN)[1].get("state") == "ready", http_("POST", "/api/sandbox/view", {}, OWN))
ck("view is no GET", http_("GET", "/api/sandbox/view", None, OWN)[0] == 404)
ck("a start from a program", http_("POST", "/api/sandbox/start", {"goal": "x"})[0] == 403)

print("== the approval card")


def card(keys, jid="j1"):
    ap = {"approval_id": "a1", "command": "Find a cat", "pattern_key": keys[0] if keys else "", "pattern_keys": keys}
    S.CHAT_JOBS[jid] = job = {"id": jid, "state": "approval", "approval": ap, "done": False}
    return job


SBX = {"job": "j1", "approval_id": "a1"}
for who, h in (("a program", {}), ("a program that names an Origin", {"Origin": "http://127.0.0.1:7788"})):
    job = card(["sandbox-computer"])
    r = http_("POST", "/api/chat/approve", dict(SBX, choice="approve"), h)
    ck("%s cannot approve it, and it stays answerable" % who, r == (403, REFUSED[0]) and "pending_choice" not in job and "_answered_approval" not in job, (r, job))
r = http_("POST", "/api/chat/approve", dict(SBX, choice="approve"), OWN)
ck("the window can", r[0] == 200 and job["pending_choice"] == "approve", r)
for name, keys, choice in (("anybody may deny it", ["sandbox-computer"], "deny"), ("another card is unchanged", ["recursive delete"], "approve"),
                           ("a card without keys", [], "approve"), ("a card without the field", None, "approve")):
    job = card(keys or [])
    if keys is None:
        del job["approval"]["pattern_keys"]
    r = http_("POST", "/api/chat/approve", dict(SBX, choice=choice))
    ck(name, r[0] == 200 and job["pending_choice"] == choice, r)
job = card(["sandbox-computer", "x"])
ck("a card that names it among others", http_("POST", "/api/chat/approve", dict(SBX, choice="approve"))[0] == 403)
real = S.__dict__.pop("_sbx_owner_ok")
job = card(["sandbox-computer"])
ck("nobody can check: refused", http_("POST", "/api/chat/approve", dict(SBX, choice="approve"), OWN)[0] == 403)
S._sbx_owner_ok = real
S.CHAT_JOBS.clear()
srv.shutdown()

print("== files somebody else wrote")
b.fresh([b.DONE])
LAST = os.path.join(X.SBX_DIR, "last.json")
for text in ('{"v":1,"state":"queued","goal":"Find it","steps":-5}', '{"v":1,"state":"running","from":{"a":1},"steps":"x","at":[]}', "[]", "{", '"running"', "\x00",
             '{"v":1,"state":"running","from":"chat","goal":"evil","line":"<b>"}', '{"state":"running"}'):
    with open(LAST, "w") as f:
        f.write(text)
    S._SBX["s"] = None
    S._sbx_after_restart()
    v = b.view()
    ck("last.json %r" % text[:40], not S._sbx_running() and v["state"] in ("ready", "failed") and v["goal"] == "" and v["result"] == ""
       and (v["state"] == "ready" or v["line"] == "The dashboard restarted, so the session ended."), v)
S._SBX["s"] = None
os.remove(LAST)
with open(X.SETUP_FILE) as f:
    good = json.load(f)
for name, d in (("a name instead of an ID", dict(good, image="evil/image:latest")), ("a flag", dict(good, image="--privileged")),
                ("a line break", dict(good, image=good["image"] + "\n--privileged")), ("a list", [good]), ("another version", dict(good, v=2))):
    with open(X.SETUP_FILE, "w") as f:
        json.dump(d, f)
    ck("setup.json with %s" % name, b.start("Find it")[0].get("error") == "off" and b.view()["state"] == "off" and fake.calls(b.home) == [])
with open(X.SETUP_FILE, "w") as f:
    json.dump(dict(good, image="sha256:" + "e" * 64), f)
fake.plan(b.home, {"image": [{"out": json.dumps({"Id": "sha256:" + "e" * 64, "Config": {"Labels": {}}})}]})
b.start("Find it")
b.idle()
ck("setup.json with somebody else's image: nothing runs from it", "run-gate" not in [c["verb"] for c in fake.calls(b.home)] and b.view()["state"] == "stale")
b.setup()
ck("nothing of it all is in the log", "Find" not in b.err.text and "Traceback" not in b.err.text, b.err.text[-500:])

b.finish(*N)
