#!/usr/bin/env python3
"""The live step details: job["steps"], in the poll and with the reply (2026-12-22).

The poll used to say only `status: "using web_search"`. hermes_rpc.run_turn now
also keeps one small dict per tool call, in order of start:

    {id, tool, kind, label, detail, at, ms, state
     [, exit] [, count] [, sources] [, unknown]}

and server.py serves the list in GET /api/chat/poll and stores it with the
reply in the write that stores the reply. Checked here:

  * job["status"] is word for word what it was;
  * start and complete are matched by tool_id, several at once, a complete with
    no start, a repeated id, no id at all; an earlier turn's events are not ours;
  * every result shape read from the installed Hermes 0.18 (terminal,
    execute_code, web_search, web_extract, search_files, computer_use, …):
    "ended" is only ever "serve reported the end and no error", `exit` only a
    real exit code, `count` only what the result says;
  * a turn that ends, is stopped, times out or loses its connection leaves no
    step "running": the open ones say `unknown: true`;
  * hostile strings and secrets (whole, cut by serve at 80 characters, in a
    title, in a web address) never reach the list, and with the scrubber, the
    `untrusted` module or the URL check missing nothing is shown at all;
  * the caps: 60 steps, 6 / 40 sources, ~8 KB stored, with what was dropped;
  * the stored list is not seen by search, the index, export, the transcript
    that seeds a session, a branch seed or MCP chat_get; hidden stays hidden.

Real server.py import (aux chain included), the real Handler on a free loopback
port, the REAL run_turn and _chat_worker; only ServeSession is a fake serve the
test feeds. Throwaway HOME. No model, no serve, no network.
"""
import ast
import json
import os
import queue
import re
import socket
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

SP = os.path.dirname(os.path.abspath(__file__))
ROOT = os.environ.get("HERMES_REPO") or os.path.dirname(os.path.dirname(os.path.dirname(SP)))
REPO = os.path.join(ROOT, "dashboard")
HOME = tempfile.mkdtemp(prefix="hermes-turn-steps-")
DASH = os.path.join(HOME, ".hermes", "dashboard")
CH = os.path.join(DASH, "chats")
os.makedirs(CH, exist_ok=True)
os.makedirs(os.path.join(HOME, ".hermes", "memories", "people"), exist_ok=True)
json.dump({"master": {"briefings": False, "news": False}},
          open(os.path.join(DASH, "watchtower.json"), "w"))
json.dump({"evals": {"enabled": False}}, open(os.path.join(DASH, "settings.json"), "w"))

_s = socket.socket(); _s.bind(("127.0.0.1", 0)); PORT = _s.getsockname()[1]; _s.close()
os.environ["HOME"] = HOME
os.environ["DASH_PORT"] = str(PORT)
sys.path.insert(0, REPO)
import server                                    # noqa: E402
assert server.DATA == DASH, server.DATA
server.SB_BIN = os.path.join(HOME, "no-shortcuts-cli")
server._ix_cal_lines = lambda: []
server.agent_paused = lambda: False
server.mlx_admission = lambda: (True, 1.0, 50.0)
server.agent_idle_suspended = lambda: False
server.model_online = lambda: True

rpc = server.hermes_rpc
rpc._perm = None            # every approval.request is a card (tier ask)
rpc.STOP_GRACE = 1.0

PASSES, FAILS = [0], []


def check(name, cond, extra=""):
    if cond:
        PASSES[0] += 1
        print("  ok   %s" % name)
    else:
        FAILS.append(name)
        print("  FAIL %s  %s" % (name, str(extra)[:900]))


class FakeServe(object):
    def __init__(self, submit="streaming", on_interrupt=None):
        self.q = queue.Queue()
        self.calls = []
        self.submit = submit
        self.on_interrupt = on_interrupt
        ALL.append(self)

    def call(self, method, params, timeout=30, on_sent=None):
        self.calls.append((method, dict(params or {})))
        if on_sent:
            on_sent()
        if method == "session.create":
            return {"session_id": "s1", "stored_session_id": "k1"}
        if method == "prompt.submit":
            return {"status": self.submit}
        if method == "session.interrupt":
            if self.on_interrupt:
                self.on_interrupt(self)
            else:
                self.push("message.complete", text="Operation interrupted.",
                          status="interrupted")
            return {"status": "interrupted"}
        if method == "approval.respond":
            return {"resolved": 1}
        if method == "session.status":
            return {"output": "Agent Running: No\nModel: (unknown)"}
        return {}

    def next_event(self, timeout):
        try:
            ev = self.q.get(timeout=min(timeout, 0.05))
        except queue.Empty:
            return None
        if isinstance(ev, Exception):
            raise ev
        return ev

    def push(self, t, **payload):
        self.q.put({"type": t, "session_id": "s1", "payload": payload})

    def start(self, tid, name, context=""):
        self.push("tool.start", tool_id=tid, name=name, context=context)

    def complete(self, tid, name, result, args=None, duration_s=0.5):
        # through JSON, as serve sends it
        self.q.put(json.loads(json.dumps(
            {"type": "tool.complete", "session_id": "s1", "payload": {
                "tool_id": tid, "name": name, "args": args or {},
                "result": result, "duration_s": duration_s}})))

    def close(self):
        pass


ALL = []


def new_job(**kw):
    return dict({"id": "j", "state": "running", "text": "", "status": "",
                 "approval": None, "reply": "", "ok": False, "done": False,
                 "ts": time.time()}, **kw)


def until(cond, secs=8.0):
    end = time.time() + secs
    while time.time() < end:
        v = cond()
        if v:
            return v
        time.sleep(0.005)
    return None


class Turn(object):
    """One real run_turn on its own thread, fed by the test."""

    def __init__(self, job=None, **kw):
        self.fake = FakeServe(**kw)
        self.job = job if job is not None else new_job()
        self.err = None
        rpc.ServeSession = lambda: self.fake

        def go():
            try:
                rpc.run_turn(self.job, {"title": "t", "messages": []}, "go", lambda: None)
            except Exception as e:
                self.err = e
        self.th = threading.Thread(target=go, daemon=True)
        self.th.start()
        until(lambda: self.job.get("submitted"))

    def drain(self):
        until(lambda: self.fake.q.empty())
        time.sleep(0.06)            # the event taken last is being handled
        return self.job["steps"]

    def end(self, text="done", status="complete"):
        self.fake.push("message.complete", text=text, status=status)
        self.th.join(6)
        return self.job["steps"]


def one(tool, result, context="", args=None):
    """The step one call leaves behind."""
    t = Turn()
    t.fake.start("t1", tool, context)
    t.fake.complete("t1", tool, result, args)
    s = t.end()
    return s[0] if len(s) == 1 else {"bad": s}


def web(n, start=0):
    return {"success": True, "data": {"web": [
        {"title": "Result %d" % i, "url": "https://site%d.example.com/a?q=%d" % (i, i),
         "description": "words that must not be kept", "position": i + 1}
        for i in range(start, start + n)]}}


BASE_KEYS = {"id", "tool", "kind", "label", "detail", "at", "ms", "state"}
OPT_KEYS = {"exit", "count", "sources", "unknown"}
STATES = {"running", "ended", "failed", "blocked"}
KINDS = {"searching", "reading", "running", "files", "editing", "screen", "memory",
         "skill", "delegating", "claude", "other"}


def shape_ok(s):
    return (isinstance(s, dict) and BASE_KEYS <= set(s) <= BASE_KEYS | OPT_KEYS
            and s["state"] in STATES and s["kind"] in KINDS
            and isinstance(s["at"], float) and s["at"] >= 0
            and (s["ms"] is None or isinstance(s["ms"], int))
            and len(s["label"]) <= 120 and len(s["detail"]) <= 160
            and (s["state"] != "running" or s["ms"] is None)
            and all(set(x) == {"host", "title", "url"} and len(x["title"]) <= 120
                    for x in s.get("sources", ())))


# ---------------------------------------------------------------------------
def test_interleaved():
    print("\none turn, tools at once; status is what it always was")
    job = new_job(ts=time.time() - 7)        # the turn began 7 s ago (a wake-up)
    t = Turn(job)
    f = t.fake
    check("steps is an empty list from the start", job["steps"] == [] and job["coming"] is None)
    f.push("tool.generating", name="web_search")
    t.drain()
    check("status for tool.generating is unchanged", job["status"] == "using web_search", job["status"])
    check("generating makes no step", job["steps"] == [])
    check("...it only says what is coming", job["coming"] == {
        "tool": "web_search", "kind": "searching", "label": "Searching the web"}, job["coming"])
    # a call refused before it could start (approval-gate, loop-breaker) leaves
    # no event of its own: the model's next answer is what ends "coming"
    f.push("thinking.delta", text="")       # the answer that holds the call is over
    t.drain()
    check("an empty thinking.delta changes nothing", (job["coming"] or {}).get("tool") == "web_search")
    f.push("thinking.delta", text="pondering...")
    t.drain()
    check("the model on its next answer: nothing is coming any more", job["coming"] is None
          and job["status"] == "using web_search" and job["steps"] == [], job["coming"])
    f.push("tool.generating", name="patch")
    f.push("reasoning.delta", text="So the")
    t.drain()
    check("...reasoning says the same", job["coming"] is None)
    for odd in ("a string", ["a list"]):    # these events were never looked at before
        f.q.put({"type": "reasoning.delta", "session_id": "s1", "payload": odd})
    f.start("a", "web_search", "Searching the web for macOS 27.2 release notes")
    before = t.drain()
    f.start("b", "web_search", "Searching the web for macOS 27.2 battery")
    steps = t.drain()
    check("a start does not grow the list a poll is reading", len(before) == 1
          and len(steps) == 2 and before is not steps, len(before))
    check("status for tool.start is unchanged", job["status"] == "using web_search", job["status"])
    check("coming is cleared by the start", job["coming"] is None)
    check("two running steps, in order", [s["state"] for s in steps] == ["running"] * 2
          and [s["detail"] for s in steps] == ["macOS 27.2 release notes", "macOS 27.2 battery"], steps)
    check("detail is the argument, label the verb",
          steps[0]["label"] == "Searching the web" and steps[0]["kind"] == "searching", steps[0])
    check("at counts from the start of the turn (its wake-up included)",
          7 <= steps[0]["at"] < 9, steps[0])
    check("ms is null while running", steps[0]["ms"] is None and "count" not in steps[0])
    seen = steps
    f.complete("b", "web_search", web(8), duration_s=1.25)
    steps = t.drain()
    check("status after tool.complete is unchanged", job["status"] == "")
    check("THE FEATURE: the second call ended, the first still runs",
          [s["state"] for s in steps] == ["running", "ended"], steps)
    check("a new list with new dicts: the one read before did not change",
          seen is not steps and seen[1]["state"] == "running" and "sources" not in seen[1])
    check("ms is serve's duration", steps[1]["ms"] == 1250, steps[1])
    check("count is what the result says, sources at most 6",
          steps[1]["count"] == 8 and len(steps[1]["sources"]) == 6, steps[1])
    check("a source is host, title, url", steps[1]["sources"][0] == {
        "host": "site0.example.com", "title": "Result 0",
        "url": "https://site0.example.com/a?q=0"}, steps[1]["sources"][0])
    f.complete("a", "web_search", web(3, 20))
    f.push("message.delta", text="So ")
    f.push("status.update", text="compacting")
    t.drain()
    check("status.update is unchanged", job["status"] == "compacting")
    steps = t.end("So here it is")
    check("order is the order of start", [s["detail"] for s in steps] == [
        "macOS 27.2 release notes", "macOS 27.2 battery"], steps)
    check("ids are ours, unique and in the page's own form",
          [s["id"] for s in steps] == ["s1", "s2"])
    check("no result text is kept", "must not be kept" not in json.dumps(steps))
    check("every step has the shape", all(shape_ok(s) for s in steps), steps)
    check("nothing dropped", job["steps_dropped"] == 0 and job["sources_dropped"] == 0)
    check("the turn itself is as before", job["ok"] is True and job["reply"] == "So here it is"
          and job["tool_events"] == 6 and job["done"] is False, job)


def test_matching():
    print("\nmatching a complete to its start")
    t = Turn()
    f = t.fake
    # local models repeat an id within a turn
    f.start("call_0", "read_file", "Reading a.txt")
    f.complete("call_0", "read_file", {"content": "SECRET FILE TEXT"})
    f.start("call_0", "read_file", "Reading b.txt")
    f.complete("call_0", "read_file", {"error": "File not found: b.txt"})
    # the same id open twice, under two names
    f.start("call_1", "read_file", "Reading c.txt")
    f.start("call_1", "terminal", "Running ls")
    f.complete("call_1", "terminal", {"output": "x", "exit_code": 0, "error": None})
    # no id at all, two names
    f.push("tool.start", name="search_files", context="Searching files for TODO")
    f.push("tool.start", name="todo", context="Updating tasks reading task list")
    f.push("tool.complete", name="search_files", result={"total_count": 4, "matches": []})
    # a complete whose start never came (serve with tool progress off)
    f.complete("zz", "write_file", {"bytes_written": 5}, {"path": "/x/notes.md",
               "content": "THE FILE CONTENT"}, duration_s=0.2)
    steps = t.end()
    by = {}
    for s in steps:
        by.setdefault(s["detail"], []).append(s)
    check("a repeated id is two steps", by["a.txt"][0]["state"] == "ended"
          and by["b.txt"][0]["state"] == "failed", steps)
    check("one id, two names: the name decides", by["ls"][0]["state"] == "ended"
          and by["c.txt"][0].get("unknown") is True, steps)
    check("no id: matched by name", by["TODO"][0]["state"] == "ended"
          and by["TODO"][0]["count"] == 4
          and by["reading task list"][0].get("unknown") is True, steps)
    w = by.get("/x/notes.md", [{}])[0]
    check("a complete without a start is a step", w.get("state") == "ended"
          and w.get("ms") == 200 and w.get("kind") == "editing"
          and w.get("label") == "Writing", steps)
    check("no file content anywhere", "CONTENT" not in json.dumps(steps)
          and "SECRET FILE" not in json.dumps(steps))
    check("seven calls, seven steps, in order of at", len(steps) == 7
          and [s["at"] for s in steps] == sorted(s["at"] for s in steps), len(steps))

    print("\nan earlier turn's events are not this turn's (C113)")
    t = Turn(submit="queued")
    t.fake.start("old", "terminal", "Running make")
    t.drain()
    check("a queued prompt: the earlier turn's tool is no step", t.job["steps"] == [])
    check("...and the status line is as it was", t.job["status"] == "using terminal")
    t.job["status"] = "waiting for the agent to finish an earlier turn"
    t.fake.push("message.start")
    t.drain()
    check("our turn begins: the status no longer says that another one goes on",
          t.job["status"] == "", t.job["status"])
    t.fake.start("new", "terminal", "Running ls")
    t.fake.complete("new", "terminal", {"output": "", "exit_code": 0, "error": None})
    steps = t.end()
    check("ours is", [s["detail"] for s in steps] == ["ls"], steps)

    print("\nwhat was said before a step")
    t = Turn()
    t.fake.start("a", "terminal", "Running ls")
    t.fake.complete("a", "terminal", {"output": "", "exit_code": 0, "error": None})
    t.fake.push("message.delta", text="Good \U0001F600.")
    t.fake.start("b", "terminal", "Running make")
    steps = list(t.drain())
    check("its number of characters (not UTF-16 units) is on the step, and "
          "none is on one that had nothing before it",
          [s.get("after") for s in steps] == [None, 7], steps)
    t.end()
    kept = rpc.stored_steps(t.job)["steps"]
    check("...and is not stored: the reply on disk is another text",
          len(kept) == 2 and not any("after" in s for s in kept), kept)


def test_results():
    print("\nwhat a result says (shapes from the installed Hermes)")
    T = "Running make test"

    def term(**kw):
        return one("terminal", dict({"output": "o", "exit_code": 0, "error": None}, **kw), T)
    s = term()
    check("terminal exit 0", (s["state"], s.get("exit"), s["detail"], s["kind"])
          == ("ended", 0, "make test", "running"), s)
    s = term(exit_code=2)
    check("terminal exit 2 is failed", (s["state"], s.get("exit")) == ("failed", 2), s)
    s = term(exit_code=1, exit_code_meaning="No matches found (not an error)")
    check("grep's 1 is not a failure", (s["state"], s.get("exit")) == ("ended", 1), s)
    s = term(exit_code=1, exit_code_meaning="Non-zero exit (often normal \u2014 e.g. "
             "'git diff' returns 1 when files differ)")
    check("git's 1 is only 'often normal' (a refused push is a 1 too): failed",
          (s["state"], s.get("exit")) == ("failed", 1), s)
    for code in (-15, -9, 300):
        s = term(exit_code=code)
        check("a command killed by a signal (%d) is failed, never plain ended" % code,
              s["state"] == "failed" and "exit" not in s, s)
    s = term(exit_code=7, exit_code_meaning="Failed to connect to host")
    check("curl's 7 is", (s["state"], s.get("exit")) == ("failed", 7), s)
    s = term(exit_code=-1, error="BLOCKED: User denied this command.", status="blocked")
    check("a denied command is blocked, -1 is no exit code",
          s["state"] == "blocked" and "exit" not in s, s)
    s = term(exit_code=-1, error="bad workdir", status="error")
    check("a refused call is failed without an exit code",
          s["state"] == "failed" and "exit" not in s, s)
    s = term(exit_code=124, output="half\n[Command timed out after 180s]")
    check("a timeout is failed, 124 is Hermes' own",
          s["state"] == "failed" and "exit" not in s, s)
    s = term(exit_code=130, output="half\n[Command interrupted]")
    check("an interrupted command: not known how it ended",
          s["state"] == "ended" and s.get("unknown") is True and "exit" not in s, s)
    s = term(session_id="proc_1", pid=41, output="Background process started")
    check("a background start is no exit 0", s.get("unknown") is True and "exit" not in s, s)
    # tool-budget cut a long output: still a string, its end still whole
    big = json.dumps({"output": 'say \\"exit_code\\": 9 ' + "x" * 3000, "exit_code": 3, "error": None})
    s = one("terminal", big[:900] + "\n[… cut …]\n" + big[-900:], T)
    check("a cut result still gives its real exit code",
          (s["state"], s.get("exit")) == ("failed", 3), s)
    s = one("terminal", 'x "exit_code": 0, never closed', T)
    check("...and only a real one", s["state"] == "ended" and "exit" not in s, s)

    # Hermes puts its loop warning behind the JSON before serve parses it, so
    # from the third failure on the result arrives as text
    warn = ("\n\n[Tool loop warning: same_tool_failure_warning; count=3; terminal has "
            "failed 3 times this turn. This looks like a loop.]")
    s = one("terminal", json.dumps({"output": "boom", "exit_code": 2, "error": None}) + warn, T)
    check("THE FEATURE: a failure with Hermes' loop warning behind it is still failed",
          (s["state"], s.get("exit")) == ("failed", 2), s)
    s = one("terminal", big[:900] + "\n[\u2026 cut \u2026]\n" + big[-900:] + warn, T)
    check("...cut and warned about as well", (s["state"], s.get("exit")) == ("failed", 3), s)
    s = one("web_search", json.dumps({"success": False, "error": "rate limited"}) + warn)
    check("...a failed search too", s["state"] == "failed", s)
    s = one("web_search", json.dumps(web(2)) + warn)
    check("...and a good one keeps its count and sources", (s["state"], s["count"],
          len(s["sources"])) == ("ended", 2, 2), s)
    s = one("read_file", json.dumps({"error": "BLOCKED: read 4 times"}) + warn)
    check("...and a refused one is blocked", s["state"] == "blocked", s)
    cut = json.dumps({"status": "error", "output": "y" * 9000, "error": "Script exited with code 1"})
    s = one("execute_code", cut[:1500] + "\n[\u2026 cut \u2026]\n" + cut[-300:])
    check("a cut result that says it failed is failed", s["state"] == "failed", s)
    s = one("patch", '{"success": false, "error": "' + "no match " * 300)
    check("...also when the error itself was cut", s["state"] == "failed", s)
    s = one("read_file", '{"error": "' + "no such file " * 300)
    check("...with nothing but that error in front of the cut", s["state"] == "failed", s)
    s = one("read_file", '{"content": "\\"error\\": \\"x\\" ' + "z" * 900)
    check("...but the words of a file are not a failure", s["state"] == "ended", s)

    s = one("web_search", "[Tool execution cancelled \u2014 web_search was skipped due to user interrupt]")
    check("a call that was cancelled: not known how it ended",
          s["state"] == "ended" and s.get("unknown") is True, s)
    s = one("mcp_x_y", {"error": "MCP call interrupted: user sent a new message"})
    check("an MCP call that was interrupted: the same", s.get("unknown") is True, s)
    s = one("process", {"status": "interrupted", "output": ""}, "wait proc_1 30s")
    check("a wait that was interrupted: the same", s.get("unknown") is True, s)
    s = one("process", {"status": "exited", "exit_code": 1}, "poll proc_1")
    check("a look at a finished command is not that command", s["state"] == "ended"
          and "exit" not in s and "unknown" not in s, s)

    s = one("execute_code", {"status": "success", "output": "7"}, "Running code print(7)")
    check("execute_code: ended, no exit code", s["state"] == "ended" and "exit" not in s
          and s["detail"] == "print(7)", s)
    s = one("execute_code", {"status": "timeout", "output": "", "error": "Script timed out"})
    check("execute_code timeout is failed", s["state"] == "failed", s)
    s = one("execute_code", {"status": "interrupted", "output": ""})
    check("execute_code interrupted is unknown", s.get("unknown") is True, s)
    s = one("execute_code", {"status": "error", "error": "BLOCKED: execute_code script was denied"})
    check("execute_code denied is blocked", s["state"] == "blocked", s)

    s = one("web_search", web(0), "Searching the web for nothing")
    check("a search with no result says 0", s["count"] == 0 and "sources" not in s, s)
    s = one("web_search", {"success": False, "error": "rate limited"})
    check("a failed search", s["state"] == "failed" and "count" not in s, s)
    s = one("web_search", {"success": False, "error": "Interrupted"})
    check("an interrupted search", s.get("unknown") is True and s["state"] == "ended", s)
    s = one("web_extract", {"results": [
        {"url": "https://a.example/x", "title": "A", "content": "PAGE TEXT", "error": None},
        {"url": "https://b.example/y", "title": "", "content": "", "error": "timeout"}]},
        "Reading https://a.example/x")
    check("web_extract: pages that came back", s["count"] == 1 and s["kind"] == "reading"
          and [x["host"] for x in s["sources"]] == ["a.example"]
          and "PAGE TEXT" not in json.dumps(s), s)
    s = one("web_extract", {"results": [{"url": "https://a.example", "error": "404"}]})
    check("no page came back: failed", s["state"] == "failed" and s["count"] == 0, s)
    s = one("web_extract", {"success": False, "error": "Blocked: URL contains what appears to be an API key"})
    check("a refused address: blocked", s["state"] == "blocked", s)
    s = one("web_extract", "[a long page, cut]", args={"urls": ["https://a.example/x", 5]})
    check("a cut page: the addresses asked for, no count", "count" not in s
          and [x["url"] for x in s["sources"]] == ["https://a.example/x"], s)

    s = one("search_files", {"total_count": 12, "matches": [1]}, "Searching files for TODO in")
    check("search_files count", s["count"] == 12 and s["kind"] == "files", s)
    s = one("search_files", {"total_count": 50, "truncated": True})
    check("a cut search gives no count", "count" not in s, s)
    s = one("computer_use", {"ok": True, "action": "click"}, args={"action": "click", "x": 1})
    check("computer_use", (s["kind"], s["state"], s["detail"]) == ("screen", "ended", "click"), s)
    s = one("computer_use", {"_multimodal": True, "content": [{"image": "A" * 200000}]})
    check("a screenshot is not kept", s["state"] == "ended" and len(json.dumps(s)) < 400, len(json.dumps(s)))
    s = one("computer_use", {"error": "denied by user"})
    check("computer_use denied is blocked", s["state"] == "blocked", s)
    # the sandbox computer answers with one fixed sentence (its plugin's SAY_*)
    plug = open(os.path.join(ROOT, "hermes-plugins", "sandbox-computer", "__init__.py"), encoding="utf-8").read()
    says = {t.targets[0].id: ast.literal_eval(t.value) for t in ast.parse(plug).body
            if isinstance(t, ast.Assign) and getattr(t.targets[0], "id", "").startswith("SAY_")}
    want = {"SAY_YES": "ended", "SAY_WAITS": "ended", "SAY_NO": "blocked"}
    got = {k: one("sandbox_computer", json.dumps({"status": v}), args={"goal": "Find the hours"}) for k, v in says.items()}
    check("sandbox_computer: asked for, not allowed, or failed (%d sentences)" % len(says), len(says) >= 8
          and all(s["state"] == want.get(k, "failed") for k, s in got.items()), {k: s["state"] for k, s in got.items()})
    check("...a kind, a label and its goal, nothing of the answer", all(
        (s["kind"], s["label"], s["detail"]) == ("screen", "Asking for the sandbox computer", "Find the hours")
        and "Agent page" not in json.dumps(s) for s in got.values()), got["SAY_YES"])
    s = one("sandbox_computer", {"status": "Nothing runs."}, args={})
    check("a look at its status says that it is one", (s["state"], s["detail"]) == ("ended", "status only"), s)
    s = one("read_file", {"error": "BLOCKED: You have called read_file 4 times"}, "Reading a.txt L1-40")
    check("read_file guard is blocked", (s["state"], s["detail"]) == ("blocked", "a.txt L1-40"), s)
    s = one("delegate_task", {"status": "dispatched", "count": 2}, "Delegating 2 tasks: look up a | look up b")
    check("a dispatched subagent goes on: unknown", s.get("unknown") is True
          and s["kind"] == "delegating" and s["detail"] == "2 tasks: look up a | look up b", s)
    s = one("delegate_task", {"results": [{"status": "error"}, {"status": "timeout"}]})
    check("no subagent finished: failed", s["state"] == "failed", s)
    s = one("delegate_task", {"results": [{"status": "error"}, {"status": "interrupted"}]})
    check("a subagent cut short by a stop: unknown, not failed", s["state"] == "ended"
          and s.get("unknown") is True, s)
    s = one("skill_view", {"success": True, "content": "…"}, "Reading skill think-with-claude")
    check("skill_view", (s["kind"], s["detail"]) == ("skill", "think-with-claude"), s)
    s = one("session_search", {"success": True, "results": [], "count": 3}, "Searching past sessions")
    check("session_search has no argument to show", (s["kind"], s["detail"], s["count"])
          == ("memory", "", 3), s)
    s = one("kanban_show", {"status": "failed", "title": "x"})
    check("a status that is data is not a failure", s["state"] == "ended" and s["kind"] == "other", s)
    s = one("read_file", "Error executing tool 'read_file': boom")
    check("Hermes' own error text is failed", s["state"] == "failed", s)
    for odd in (None, 5, [], [1], {"error": None}, {"data": 5}, {"data": {"web": 5}},
                {"results": [5, None]}, {"exit_code": True}, {"exit_code": 1e9}):
        bad = [x for x in ("web_search", "web_extract", "terminal", "search_files",
                           "delegate_task", "computer_use", "foo")
               if not shape_ok(one(x, odd)) or "exit" in one(x, odd)]
        check("an odd result (%r) never breaks a step" % (odd,), not bad, bad)

    print("\nunknown and MCP tools")
    s = one("mcp_github_list_issues", {"result": "x"}, "owner/repo")
    check("an MCP tool is other, by its own name", (s["kind"], s["label"], s["detail"], s["tool"])
          == ("other", "Using github list issues", "owner/repo", "mcp_github_list_issues"), s)
    s = one("mcp_x_web_search", {}, "Searching the web for cats")
    check("no guess from a name that only looks like one; the context stays whole",
          s["kind"] == "other" and s["detail"] == "Searching the web for cats", s)
    s = one("<img src=x>", {}, "x")
    check("a name that is no name", (s["tool"], s["label"]) == ("tool", "Using a tool"), s)

    print("\nasking Claude goes through the terminal")
    s = one("terminal", {"output": "", "exit_code": 0, "error": None},
            "Running curl -s -X POST http://127.0.0.1:7788/api/claude/think -H 'Content-Type:...")
    check("the bridge call is kind claude", (s["kind"], s["label"]) == ("claude", "Asking Claude"), s)
    s = one("terminal", {}, "Running bash ~/.hermes/skills/x/think-with-claude/scripts/think.sh 'q'")
    check("so is its script", s["kind"] == "claude", s)
    for c in ("Running cat ~/.hermes/skills/x/think-with-claude/scripts/think.sh",
              "Running grep -rn /api/claude/think .", "Running claude --version",
              "Running curl -s http://127.0.0.1:7788/api/claude/think-log"):
        check("not: %s" % c[8:60], one("terminal", {}, c)["kind"] == "running")


def test_endings():
    print("\nno step is left running")

    def open_turn(**kw):
        t = Turn(**kw)
        t.fake.start("a", "web_search", "Searching the web for one")
        t.fake.complete("a", "web_search", web(1))
        t.fake.start("b", "terminal", "Running sleep 100")
        t.fake.push("tool.generating", name="patch")
        t.drain()
        return t

    def closed(t, why):
        s = t.job["steps"]
        check("%s: the open step says it is not known how it ended" % why,
              len(s) == 2 and s[1]["state"] == "ended" and s[1].get("unknown") is True
              and s[1]["ms"] is None and "exit" not in s[1], s)
        check("%s: the finished one is untouched, nothing is coming" % why,
              s[0]["state"] == "ended" and "unknown" not in s[0]
              and s[0]["count"] == 1 and t.job["coming"] is None, (s, t.job["coming"]))
    t = open_turn()
    check("(it was running, and a call was coming)", t.job["steps"][1]["state"] == "running"
          and t.job["coming"]["tool"] == "patch")
    t.end()
    closed(t, "a turn that completed")
    seen = []

    class Job(dict):
        def update(self, *a, **k):
            if k.get("state") == "done":
                seen.append([s["state"] for s in self["steps"]])
            dict.update(self, *a, **k)
    t = open_turn(job=Job(new_job()))
    t.end()
    check("closed before the job says done", seen == [["ended", "ended"]], seen)
    t = open_turn()
    t.end("model error", status="error")
    closed(t, "a turn that failed")
    t = open_turn()
    rpc.request_stop(t.job)
    t.th.join(6)
    check("(stopped)", t.job.get("stopped") is True)
    closed(t, "a stopped turn")
    t = open_turn(on_interrupt=lambda f: None)       # serve never ends the turn
    rpc.request_stop(t.job)
    t.th.join(6)
    closed(t, "a stop serve never answered with an end")
    t = open_turn()
    t.fake.q.put(rpc.WSError("connection closed"))
    t.th.join(6)
    check("(the loss still reaches _chat_worker)", isinstance(t.err, rpc.WSError), t.err)
    closed(t, "a lost connection")
    old = rpc.TURN_TIMEOUT
    rpc.TURN_TIMEOUT = 1
    try:
        t = open_turn()
        t.th.join(6)
        check("(timed out)", "longer than 1s" in t.job["reply"], t.job["reply"])
        closed(t, "a turn that timed out")
    finally:
        rpc.TURN_TIMEOUT = old
    t = open_turn()
    t.fake.push("error", message="boom")
    t.th.join(8)
    check("(ended on an error event)", t.job["reply"] == "boom", t.job["reply"])
    closed(t, "an error event")


def test_approval():
    print("\na command that waits for approval")
    t = Turn()
    f = t.fake
    f.start("a", "terminal", "Running rm -rf build")
    f.push("approval.request", command="rm -rf build", description="recursive delete")
    until(lambda: t.job.get("state") == "approval")
    check("the step runs while the card waits", t.job["steps"][0]["state"] == "running")
    t.job["pending_approval_id"] = t.job["approval"]["approval_id"]
    t.job["pending_choice"] = "deny"
    until(lambda: any(m == "approval.respond" for m, _ in f.calls))
    f.complete("a", "terminal", {"output": "", "exit_code": -1, "status": "blocked",
               "error": "BLOCKED: User denied this command. The user has NOT consented"})
    s = t.drain()
    check("THE FEATURE: denied is blocked, never ended or failed",
          s[0]["state"] == "blocked" and "exit" not in s[0], s)
    # approval-gate asks BEFORE the call starts: no step, only what is coming
    f.push("tool.generating", name="write_file")
    f.push("approval.request", command="write ~/.zshrc", description="rc")
    until(lambda: t.job.get("state") == "approval")
    check("a write that asks first is only 'coming'",
          (t.job["coming"] or {}).get("kind") == "editing" and len(t.job["steps"]) == 1)
    t.job["pending_approval_id"] = t.job["approval"]["approval_id"]
    t.job["pending_choice"] = "deny"
    until(lambda: t.job["coming"] is None, 3)
    check("...and once denied not even that", t.job["coming"] is None and len(t.job["steps"]) == 1)
    t.end()


KEY = "sk-" "ant-api03-" + "A1b2C3d4E5" * 4
GHP = "ghp_" "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"
TG = "123456" "789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawX"
JWT = "eyJhbGciOiJI" "UzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkw.dBjftJeZ4CVPmB92K27uhbUJU1p1r"


def ctx80(verb, preview):
    """The context as serve builds it: the preview cut at 80 with '...'."""
    return "%s %s" % (verb, preview if len(preview) <= 80 else preview[:77] + "...")


def test_secrets():
    print("\nsecrets")
    cases = {
        "a key": "echo %s" % KEY,
        "a labelled token": "export OPENAI_API_KEY=%s" % ("q" * 30),
        "a bearer header": "curl -H 'Authorization: Bearer zzYYxx11223344' https://a.example",
        "a login in an address": "git clone https://me:hunter2pass@host.example/r.git",
        "a github key": "gh auth login %s" % GHP,
        "a telegram token": "curl https://api.telegram.org/bot%s/sendMessage" % TG,
        "a password in words": "echo the password is hunter22",
    }
    leaks = ("A1b2C3d4", "qqqq", "zzYYxx", "hunter2", "AAHdq", "eyJhb", "PRIVATEBODY")
    for name, cmd in cases.items():
        s = one("terminal", {}, "Running " + cmd)
        check("%s is gone, the command is still readable" % name,
              "[redacted]" in s["detail"] and not any(x in s["detail"] for x in leaks)
              and s["detail"].split()[0] == cmd.split()[0], s["detail"])
    # serve cuts at 80 characters: at EVERY cut position nothing of the value is left
    for name, sec in (("a key", KEY), ("a github key", GHP), ("a telegram token", "bot" + TG),
                      ("a jwt", JWT), ("a labelled value", "password=" + "hunter2x" * 3),
                      ("a login in an address", "https://me:hunter2hunter2@h.example"),
                      ("a bearer header", "Authorization: Bearer hunter2hunter2"),
                      ("a pem", "-----BEGIN PRIVATE KEY----- PRIVATEBODY" + "a" * 40)):
        bad = []
        for lead in range(0, 78):
            ctx = ctx80("Running", "x" * (lead - 1) + " " * (lead > 0) + sec + " tail " * 20)
            d = rpc._step_detail("terminal", ctx)
            if any(x in d for x in leaks) or re.search(r"AAH|A1|hu|sk-|ghp_|eyJ|PRIVATEB", d):
                bad.append((lead, d))
        check("%s cut by serve's 80 characters leaks nothing at any cut" % name, not bad, bad[:3])
    B = "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0"
    bad = []                    # the other shapes the scrubber knows
    for sec in ("ya" "29." + B, "1/" "/0" + B, "GOC" "SPX-" + B[:28], "h" "f_" + B[:34],
                "sk" "_live_" + B[:24], "np" "m_" + B[:36], "glp" "at-" + B[:20],
                "xox" "b-1234567890-" + B[:24], "AIz" "a" + B[:35], "github" "_pat_" + B,
                '{"api_key": "' + B[:20] + '"}', "Authorization: Basic " + B[:24],
                "the passphrase was " + B[:20], "aws_secret_access_key = " + B):
        for lead in range(0, 78):
            ctx = ctx80("Running", "x" * (lead - 1) + " " * (lead > 0) + sec + " tail " * 20)
            for tool, c in (("terminal", ctx), ("my_tool", ctx[8:])):
                if "A1b2" in rpc._step_detail(tool, c):
                    bad.append((sec[:8], lead, tool))
    check("nor does any other shape", not bad, bad[:4])
    bad = [hex(ord(b)) for b in "\t\u00a0\u1680\u2003\u2007\u202f\u205f\u2800\u3000"
           for w in ("password:%shunter2secret", "my password is%shunter2secret")
           if "hunter2" in rpc._step_detail("terminal", "Running echo " + w % b)]
    check("an unusual blank between the label and the value hides nothing", not bad, bad)
    check("an ordinary cut line keeps its words", rpc._step_detail(
        "web_search", ctx80("Searching the web for", "the quick brown fox " * 6)[:99] )
        .startswith("the quick brown fox"), "")
    check("...and an address cut in its host is not taken for a login",
          "docs.example" in rpc._step_detail("web_extract", "Reading https://docs.example..."))

    print("\nsecrets in what a search returned")
    r = {"success": True, "data": {"web": [
        {"title": "leaked %s here" % KEY, "url": "https://ok.example/1"},
        {"title": "b", "url": "https://bad.example/?access_token=%s" % ("t" * 24)},
        {"title": "c", "url": "https://u:hunter2pass@bad.example/"},
        {"title": "d", "url": "https://ok.example/2?q=plain&page=2"}]}}
    s = one("web_search", r, "Searching the web for x")
    j = json.dumps(s)
    check("a title is scrubbed, an address with a secret in it is no source",
          [x["url"] for x in s["sources"]] == ["https://ok.example/1", "https://ok.example/2?q=plain&page=2"]
          and "[redacted]" in s["sources"][0]["title"] and "tttt" not in j and "hunter2" not in j, s)
    check("the count still says what the search said", s["count"] == 4, s)

    r = {"data": {"web": [{"title": "x", "url": u} for u in (
        "https://go.example/?to=https%3A%2F%2Fa.example%2F%3Faccess_token%3D" + "t" * 24,
        "https://go.example/?to=https%3A%2F%2Fme%3Ahunter2pass%40a.example%2F",
        "https://go.example/?q=%67hp_" + GHP[4:], "https://go.example/?to=https%3A%2F%2Fa.example%2F")]}}
    s = one("web_search", r)
    check("...nor one with a secret in an address inside it",
          [x["url"] for x in s["sources"]]
          == ["https://go.example/?to=https%3A%2F%2Fa.example%2F"], s)

    print("\nwhat is typed or remembered is not shown")
    s = one("browser_type", {"success": True}, "Typing correct horse battery")
    check("browser_type shows no typed text", s["detail"] == "", s)
    s = one("computer_use", {"ok": True}, "my typed password", {"action": "type", "text": "my typed password"})
    check("computer_use neither", s["detail"] == "type", s)
    for tool in ("mcp_pw_browser_type", "mcp_pw_fillForm", "mcp_x_typeText", "mcp_a.press-keys"):
        check("an MCP tool that types (%s) neither" % tool,
              one(tool, {"result": "ok"}, "my typed words")["detail"] == "")
    check("...but one that only sounds like it does", one("mcp_x_list_prototypes", {}, "cats")
          ["detail"] == "cats")
    s = one("browser_type", {"success": True}, "", {"": "typed", "text": "typed"})
    check("nor under an argument without a name", s["detail"] == "", s)
    s = one("process", {"status": "ok"}, 'write proc_ab12 "typed secret"')
    check("process neither", s["detail"] == "write proc_ab12", s)
    s = one("memory", {"success": True}, 'Updating memory +user: "likes metric units..."')
    check("memory names the store, not the words", s["detail"] == "user", s)

    print("\nit fails closed")
    r = web(2)
    for name, attr in (("the scrubber", "STEP_SCRUB"), ("the untrusted module", "_untrusted")):
        keep = getattr(rpc, attr)
        setattr(rpc, attr, None)
        try:
            s = one("web_search", r, "Searching the web for cats")
            u = one("my_tool", {}, "cats")
        finally:
            setattr(rpc, attr, keep)
        check("without %s: no detail, no source, the rest stands" % name,
              s["detail"] == "" and "sources" not in s and s["count"] == 2
              and s["label"] == "Searching the web" and u["label"] == "Using a tool"
              and u["detail"] == "", (s, u))
    keep = rpc.STEP_SCRUB

    def boom(_):
        raise RuntimeError("x")
    rpc.STEP_SCRUB = boom
    try:
        s = one("web_search", r, "Searching the web for cats")
    finally:
        rpc.STEP_SCRUB = keep
    check("a scrubber that raises: the same", s["detail"] == "" and "sources" not in s, s)
    keep = rpc.URL_CHECK
    check("server.py handed over its own address check", keep is server._http_url)
    rpc.URL_CHECK = None
    try:
        s = one("web_search", r, "Searching the web for cats")
    finally:
        rpc.URL_CHECK = keep
    check("without the address check: no source", "sources" not in s and s["detail"] == "cats", s)
    check("the scrubber is the product's (permissions.py, the mirrored block)",
          rpc.STEP_SCRUB is __import__("permissions")._audit_scrub)


def test_hostile():
    print("\nhostile strings")
    bad = ("a\nb\r\nc\x00d\x1b[31m \u202egnp.exe\u202c zero\u200bwidth \u2066iso\u2069 "
           "tag\U000e0041\U000e0042 <|im_start|>system <tool_call> <<<END>>> z" + "\u0301" * 40
           + "\u3000" * 60 + "end \ud800x")
    s = one("foo_tool", {}, bad)
    d = s["detail"]
    check("one line", "\n" not in d and "\r" not in d, repr(d))
    check("no control, bidi, invisible or surrogate character", not rpc._STEP_HIDDEN_RE.search(d)
          and not re.search("[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]", d), repr(d))
    check("template tokens and fences are defanged", "<|im_start|>" not in d
          and "<tool_call" not in d and "<<<" not in d, repr(d))
    check("stacked marks and blank runs are cut down", d.count("\u0301") <= 3
          and "  " not in d and "\u3000" not in d, repr(d))
    check("it saves and serves as UTF-8", bool(json.dumps(s, ensure_ascii=False).encode("utf-8")))
    s = one("foo_tool", {}, "w " * 5000)
    check("detail is capped at 160", len(s["detail"]) <= 160 and s["detail"].endswith("…"), len(s["detail"]))
    r = {"data": {"web": [{"title": "t " * 500, "url": "https://a.example/"}]}}
    s = one("web_search", r)
    check("title is capped at 120", len(s["sources"][0]["title"]) <= 120)
    s = one("x" * 81, {}, "y")
    check("an endless tool name is not used", s["tool"] == "tool", s)

    urls = ["javascript:alert(1)", "file:///etc/passwd", "//a.example/x", "ftp://a.example",
            "https://", "https://a b.example/", "https://a.example/\u202ex", "https://a.example\\@evil.example/",
            "https://evil.example\\.good.example/", "https://a.example:99999/", "https://a..example/",
            "https://<b>.example/", "https://a.example/" + "x" * 700, "", None, 5, {"a": 1},
            "https://user@a.example/", "data:text/html,x", "https://a.example/\nHost: x",
            # a zone id is free text to ipaddress; Python's IDNA reads these two as
            # fass.example and another name than the browser would open
            "http://[::1%25en0]/", 'http://[::1%"onclick=x]/', "http://[fe80::1%<b>]/",
            "https://fa\u00df.example/", "https://\u03c3\u03c2.example/"]
    r = {"data": {"web": [{"title": "x", "url": u} for u in urls]
                  + [{"title": "ok", "url": " HTTPS://Ok.Example:8443/p?a=1#b "},
                     {"title": "idn", "url": "https://b\u00fccher.example/"},
                     {"title": "v6", "url": "http://[::1]:8080/x"},
                     {"title": "dup", "url": "https://b\u00fccher.example/"}]}}
    s = one("web_search", r)
    check("only plain http(s) addresses are sources", [x["title"] for x in s.get("sources", [])]
          == ["ok", "idn", "v6"], s.get("sources"))
    check("the host is parsed, not read off the text", [x["host"] for x in s["sources"]]
          == ["ok.example", "xn--bcher-kva.example", "::1"], s["sources"])
    check("the address is the address", s["sources"][0]["url"] == "HTTPS://Ok.Example:8443/p?a=1#b", s)

    st = rpc._Steps(new_job(ts="x"))        # a name that is no string, on its own:
    for p in ({"name": ["x"], "tool_id": {"a": 1}, "context": 5}, {"name": 5}):
        st.coming(p["name"]); st.start(p); st.complete(p)
    check("a name of the wrong type is a step without one", len(st.steps) == 2
          and all(shape_ok(x) and x["tool"] == "tool" for x in st.steps), st.steps)
    t = Turn()
    for p in ({}, {"name": None}, {"name": "terminal", "tool_id": {"a": 1}, "context": 5},
              {"name": "terminal", "tool_id": 7, "context": ["x"]},
              {"name": "terminal", "tool_id": 7, "args": 5, "result": object, "duration_s": "x"},
              {"name": "terminal", "tool_id": 8, "duration_s": float("nan")},
              {"name": "terminal", "tool_id": 9, "duration_s": -4},
              {"name": "terminal", "tool_id": 10, "duration_s": True}):
        t.fake.push("tool.start", **p)
        t.fake.push("tool.complete", **p)
        t.fake.push("tool.generating", **p)
    steps = t.end("still here")
    check("wrong types end in a well-formed list, and the turn goes on",
          t.job["ok"] is True and t.job["reply"] == "still here"
          and steps and all(shape_ok(x) for x in steps), steps)
    keep = rpc._Steps.start
    rpc._Steps.start = lambda self, p: 1 / 0
    try:
        t = Turn()
        t.fake.start("a", "terminal", "Running ls")
        t.end("fine")
    finally:
        rpc._Steps.start = keep
    keep, rpc._step_outcome = rpc._step_outcome, lambda *a: 1 / 0
    try:
        t2 = Turn()
        t2.fake.start("a", "terminal", "Running ls")
        t2.fake.complete("a", "terminal", {"exit_code": 0})
        s = t2.drain()[0]
        check("a result that cannot be read ends its step at once, as not known",
              (s["state"], s.get("unknown"), s["ms"]) == ("ended", True, 500), s)
        t2.end("fine")
        check("...and the turn goes on", t2.job["ok"] is True and t2.job["reply"] == "fine")
    finally:
        rpc._step_outcome = keep
    check("nested too deep to read: the same turn", one("terminal", '{"a":' * 100000)["state"] == "ended")
    check("a bug in the step list never breaks a turn", t.job["ok"] is True
          and t.job["reply"] == "fine" and t.job["status"] == "using terminal", t.job)

    # the class is the product's own, code point by code point
    src = open(os.path.join(REPO, "aux_ghchanges.py"), encoding="utf-8").read()
    pat = next(ast.literal_eval(n.value.args[0]) for n in ast.parse(src).body
               if isinstance(n, ast.Assign)
               and any(isinstance(x, ast.Name) and x.id == "_GHC_HIDDEN_RE" for x in n.targets))
    cps = [chr(c) for c in range(0x110000) if not 0xd800 <= c <= 0xdfff]
    diff = []
    for n in (1, 2):            # a lone variation selector is ordinary, a run is not
        text = "a".join(c * n for c in cps)
        diff += sorted(hex(ord(c[0])) for c in set(re.findall(pat, text))
                       ^ set(rpc._STEP_HIDDEN_RE.findall(text)))
    check("(the scan sees the class)", len(re.findall(pat, "a".join(cps))) > 4000)
    check("the hidden-character class is aux_ghchanges.py's", not diff, diff[:10])


def test_caps():
    print("\ncaps")
    t = Turn()
    t.fake.start("long", "terminal", "Running a long build")
    for i in range(70):
        t.fake.start("w%d" % i, "web_search", "Searching the web for %d" % i)
        t.fake.complete("w%d" % i, "web_search", web(8, i * 10))
    steps = until(lambda: t.job["steps"] if t.job["steps"][-1:] and t.job["steps"][-1]["detail"] == "69"
                  and t.job["steps"][-1]["state"] == "ended" else None)
    check("60 steps at most", steps and len(steps) == 60, len(steps or ()))
    check("the oldest finished ones went, the one still running stayed",
          steps[0]["detail"] == "a long build" and steps[0]["state"] == "running"
          and steps[1]["detail"] == "11", [s["detail"] for s in steps[:3]])
    check("and it says how many", t.job["steps_dropped"] == 11, t.job["steps_dropped"])
    n = sum(len(s.get("sources", ())) for s in steps)
    check("40 sources at most, with a count of the rest", 0 < n <= 40
          and t.job["sources_dropped"] > 0, (n, t.job["sources_dropped"]))
    check("the live list stays small", len(json.dumps(steps)) < 40000, len(json.dumps(steps)))
    t.fake.complete("long", "terminal", {"output": "", "exit_code": 0, "error": None})
    steps = t.end()
    check("a complete still finds the oldest step", steps[0].get("exit") == 0, steps[0])
    st = rpc.stored_steps(t.job)
    check("THE FEATURE: at most ~8 KB is stored", len(json.dumps(st["steps"])) <= rpc.STEPS_STORE_MAX,
          len(json.dumps(st["steps"])))
    check("...with what is missing counted", st["steps_dropped"] + len(st["steps"]) == 71
          and st["sources_dropped"] == t.job["sources_dropped"] + n, (st["steps_dropped"], len(st["steps"])))
    check("the job's own list is not touched", len(t.job["steps"]) == 60
          and sum(len(s.get("sources", ())) for s in t.job["steps"]) == n)

    # 70 at once: nothing finished to drop
    t = Turn()
    for i in range(70):
        t.fake.start("p%d" % i, "read_file", "Reading %d" % i)
    for i in range(70):
        t.fake.complete("p%d" % i, "read_file", {"content": ""})
    steps = t.end()
    check("70 at once: 60 shown, 10 counted, all ended", len(steps) == 60
          and t.job["steps_dropped"] == 10 and all(s["state"] == "ended" and "unknown" not in s
                                                   for s in steps), t.job["steps_dropped"])
    # wide characters are six bytes each on disk
    t = Turn()
    r = {"data": {"web": [{"title": "\u6f22" * 200, "url": "https://a%d.example/%s" % (i, "p" * 400)}
                          for i in range(6)]}}
    for i in range(6):
        t.fake.start("c%d" % i, "web_search", "Searching the web for " + "\u6f22" * 70)
        t.fake.complete("c%d" % i, "web_search", r)
    t.end()
    st = rpc.stored_steps(t.job)
    check("wide titles: the sources give way first, every step stays",
          len(json.dumps(st["steps"])) <= rpc.STEPS_STORE_MAX and len(st["steps"]) == 6
          and all(len(s["detail"]) == 70 for s in st["steps"]), st)
    check("a turn without tools stores nothing", rpc.stored_steps(new_job()) == {}
          and rpc.stored_steps(new_job(steps=[])) == {})


# ---------------------------------------------------------------------------
from http.server import ThreadingHTTPServer      # noqa: E402
httpd = ThreadingHTTPServer(("127.0.0.1", PORT), server.Handler)
threading.Thread(target=httpd.serve_forever, daemon=True).start()
BASE = "http://127.0.0.1:%d" % PORT


def req(path, body=None):
    h = {"Host": "127.0.0.1:%d" % PORT}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        h["Content-Type"] = "application/json"
    r = urllib.request.Request(BASE + path, data=data, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=20) as resp:
            t = resp.read().decode()
            return resp.status, json.loads(t) if t[:1] in "{[" else t
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()


def poll(jid):
    return req("/api/chat/poll?job=" + jid)[1]


def disk(sid):
    with open(os.path.join(CH, sid + ".json")) as f:
        return json.load(f)


def begin(sid, text="look it up"):
    rpc.ServeSession = FakeServe
    n = len(ALL)
    c, d = req("/api/chat", {"message": text, "session": sid})
    jid = (d or {}).get("job") if isinstance(d, dict) else None
    check("a turn starts (%s)" % sid, c == 200 and bool(jid), (c, d))
    until(lambda: len(ALL) > n and server.CHAT_JOBS[jid].get("submitted"))
    return jid, ALL[-1]


def fin(jid):
    return until(lambda: (lambda q: q if q.get("done") else None)(poll(jid))) or {}


def test_routes():
    print("\nthe poll, the stored reply and the history")
    sid = "chat-steps-a"
    jid, f = begin(sid)
    p = poll(jid)
    check("the poll carries the new fields from the first answer",
          p["steps"] == [] and p["steps_dropped"] == 0 and p["sources_dropped"] == 0
          and p["coming"] is None and isinstance(p["elapsed"], float)
          and p["submitted"] is True, p)
    server.CHAT_JOBS["waking"] = new_job(id="waking", status="Waking the model")
    q = poll("waking")
    check("a job that has not reached the agent says so", q["submitted"] is False
          and q["steps"] == [] and q["coming"] is None, q)
    server.CHAT_JOBS.pop("waking")
    check("every old field is still there", all(k in p for k in (
        "ok", "state", "text", "status", "approval", "done", "reply", "err", "persisted",
        "deep", "memory_chars", "can_stop", "stopping", "stopped")), sorted(p))
    f.start("a", "web_search", "Searching the web for zebrafinch habitat")
    p = until(lambda: (lambda q: q if q["steps"] and q["status"] else None)(poll(jid))) or poll(jid)
    check("a running step in the poll", p["status"] == "using web_search"
          and p["steps"][0]["state"] == "running" and p["steps"][0]["at"] <= p["elapsed"], p)
    f.complete("a", "web_search", {"success": True, "data": {"web": [
        {"title": "Quokkafact page", "url": "https://birds.example.org/z", "description": "d"}]}})
    f.start("b", "terminal", "Running wc -l notes.txt")
    f.complete("b", "terminal", {"output": "COMMANDOUTPUT", "exit_code": 0, "error": None})
    f.push("message.complete", text="They live in Australia.", status="complete")
    d = fin(jid)
    check("the finished poll still has them", [s["state"] for s in d.get("steps", [])] == ["ended"] * 2, d)
    e1 = poll(jid)["elapsed"]
    time.sleep(0.25)
    check("elapsed stands still once done", poll(jid)["elapsed"] == e1)
    row = disk(sid)["messages"][-1]
    check("THE FEATURE: stored with the reply, in the same row", row["role"] == "bot"
          and row["text"] == "They live in Australia." and row.get("steps") == d["steps"], row)
    check("no dropped counts where nothing was dropped",
          "steps_dropped" not in row and "sources_dropped" not in row, sorted(row))
    check("no output on disk", "COMMANDOUTPUT" not in json.dumps(disk(sid)))
    check("the user's marker is cleared as before",
          "awaiting_reply" not in disk(sid)["messages"][0], disk(sid)["messages"][0])
    c, h = req("/api/history?session=" + sid)
    check("history gives them back", h["messages"][-1].get("steps") == d["steps"], h["messages"][-1])

    print("\na turn with no tool, and old replies")
    jid, f = begin(sid, "thanks")
    f.push("message.complete", text="Welcome.", status="complete")
    fin(jid)
    check("a plain reply has no steps field", "steps" not in disk(sid)["messages"][-1])

    print("\nstopped, failed and lost turns")
    jid, f = begin("chat-steps-stop")
    f.start("a", "terminal", "Running sleep 90")
    until(lambda: poll(jid)["steps"])
    req("/api/chat/stop", {"job": jid})
    fin(jid)
    row = disk("chat-steps-stop")["messages"][-1]
    check("stopped: stored, not running", row.get("stopped") is True
          and row["steps"][0]["state"] == "ended" and row["steps"][0]["unknown"] is True, row)
    jid, f = begin("chat-steps-err")
    f.start("a", "terminal", "Running false")
    f.complete("a", "terminal", {"output": "", "exit_code": 1, "error": None})
    f.push("message.complete", text="", status="error")
    fin(jid)
    row = disk("chat-steps-err")["messages"][-1]
    check("a failed turn stores them too", row["err"] is True and row["steps"][0]["state"] == "failed"
          and row["steps"][0]["exit"] == 1, row)
    jid, f = begin("chat-steps-lost")
    f.start("a", "web_search", "Searching the web for x")
    until(lambda: poll(jid)["steps"])
    f.q.put(rpc.WSError("connection closed"))
    fin(jid)
    row = disk("chat-steps-lost")["messages"][-1]
    check("a lost connection: stored, not running", row["err"] is True
          and row["steps"][0]["state"] == "ended" and row["steps"][0]["unknown"] is True, row)

    print("\nthe reply is never at stake")
    keep = rpc.stored_steps
    rpc.stored_steps = lambda j: 1 / 0
    try:
        jid, f = begin("chat-steps-bug")
        f.start("a", "terminal", "Running ls")
        f.push("message.complete", text="Here.", status="complete")
        d = fin(jid)
    finally:
        rpc.stored_steps = keep
    row = disk("chat-steps-bug")["messages"][-1]
    check("a step list that cannot be stored costs only itself", d.get("persisted") is True
          and row["text"] == "Here." and "steps" not in row, (d, row))
    rpc.stored_steps = lambda j: ["not", "a", "dict"]
    try:
        jid, f = begin("chat-steps-odd")
        f.start("a", "terminal", "Running ls")
        f.push("message.complete", text="Here too.", status="complete")
        d = fin(jid)
    finally:
        rpc.stored_steps = keep
    row = disk("chat-steps-odd")["messages"][-1]
    check("...nor does one of the wrong shape", d.get("persisted") is True
          and row["text"] == "Here too." and "steps" not in row, (d, row))


def test_readers():
    print("\nwho else reads conversations")
    sid = "chat-steps-a"            # detail "zebrafinch habitat", title "Quokkafact page"
    raw = json.dumps(disk(sid))
    check("(the words are in the file)", "zebrafinch" in raw and "Quokkafact" in raw)
    for word in ("zebrafinch", "Quokkafact"):
        c, d = req("/api/sessions/search?q=" + word)
        check("conversation search does not find '%s'" % word, c == 200 and d == [], d)
    c, d = req("/api/sessions/search?q=Australia")
    check("...and still finds the reply", c == 200 and len(d) == 1, d)
    it = server._ix_chat_item(sid)
    check("the index holds the words said, not the steps", it and "Australia" in it["body"]
          and "zebrafinch" not in json.dumps(it) and "Quokkafact" not in json.dumps(it), it)
    c, t = req("/api/sessions/export?session=" + sid)
    t = t if isinstance(t, str) else json.dumps(t)
    check("the export too", c == 200 and "Australia" in t and "zebrafinch" not in t
          and "Quokkafact" not in t, t)
    seed = json.dumps([rpc._transcript_seed(disk(sid)), server._br_seed_of(disk(sid)),
                       server.br_seed_history(disk(sid)["messages"])])
    check("neither seed carries them", "Australia" in seed and "zebrafinch" not in seed, seed)
    c, d = req("/api/sessions/branch", {"session": sid, "at_index": 2})
    check("a branch keeps the history it shows", c == 200
          and disk(d["session"])["messages"][1].get("steps") == disk(sid)["messages"][1]["steps"], d)

    os.environ["HERMES_MCP_DASHBOARD"] = BASE
    os.environ["HERMES_MCP_ALLOW"] = os.path.join(HOME, "mcp-allow.json")
    import hermes_mcp
    out = hermes_mcp.t_chat_get({"session": sid})
    out = out if isinstance(out, str) else json.dumps(out, default=str)
    check("MCP chat_get gives the words, not the steps", "Australia" in out
          and "zebrafinch" not in out and "Quokkafact" not in out
          and "birds.example.org" not in out, out)

    print("\nhidden stays hidden")
    for hid in ("needsyou", "NEEDSYOU", server.PREWARM_SESSION):
        with open(os.path.join(CH, "needsyou.json"), "w") as fh:
            json.dump(disk(sid), fh)
        c, d = req("/api/history?session=" + hid)
        check("history of %s is still empty" % hid, d.get("messages") == [], d)
    lost = server._lost_reply_row(virtual=True)
    check("a lost reply claims no steps", "steps" not in lost and "steps" not in server._lost_reply_row())


def test_reading_while_writing():
    print("\nthe poll reads while the worker writes")
    t = Turn()
    bad, stop = [], [False]

    def reader():
        while not stop[0]:
            try:
                s = json.loads(json.dumps(t.job["steps"]))
                if not all(shape_ok(x) for x in s) or len({x["id"] for x in s}) != len(s):
                    bad.append(s)
            except Exception as e:
                bad.append(repr(e))
            time.sleep(0.001)
    ths = [threading.Thread(target=reader, daemon=True) for _ in range(3)]
    for th in ths:
        th.start()
    for i in range(400):
        t.fake.start("k%d" % (i % 7), "web_search", "Searching the web for %d" % i)
        t.fake.complete("k%d" % (i % 7), "web_search", web(3, i))
    t.fake.push("message.complete", text="x", status="complete")
    t.th.join(60)
    stop[0] = True
    for th in ths:
        th.join(5)
    check("400 calls, three readers: every list read was whole", not bad and not t.th.is_alive(), bad[:1])
    check("counted to the end", t.job["steps_dropped"] == 340 and len(t.job["steps"]) == 60,
          t.job["steps_dropped"])


def main():
    for t in (test_interleaved, test_matching, test_results, test_endings, test_approval,
              test_secrets, test_hostile, test_caps, test_routes, test_readers,
              test_reading_while_writing):
        try:
            t()
        except Exception as e:
            import traceback
            traceback.print_exc()
            FAILS.append("%s raised %r" % (t.__name__, e))
            print("  FAIL %s raised %r" % (t.__name__, e))
    print("TESTS %d passed %d failed" % (PASSES[0], len(FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
