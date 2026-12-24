#!/usr/bin/env python3
"""The approval gate keeps the agent off Hermes' own dashboard.

The agent has a browser of its own. It can open the dashboard on this Mac, and a
click there carries the dashboard page's own Origin, so the server's owner check
would take it for the owner's. Driven through the REAL _pre_tool_call of
hermes-plugins/approval-gate, with Hermes' browser modules replaced by a small
pretend browser that really has a page, tabs and redirects:

  * an address of the dashboard in any spelling, in any browser, web-read or
    picture tool, is refused, before the browser is asked anything;
  * opening an allowed page that redirects to the dashboard, then clicking: the
    click is refused; so is one with the dashboard in a tab behind (browser_cdp);
  * what such a redirect showed is taken out of browser_navigate's own answer;
  * a page that cannot be read is refused, never guessed; so is a crash;
  * a page that cannot answer (a dialog, a Camofox server without /evaluate) is
    read from the browser's own list; the refusal says what is in the way;
  * a number after a colon, in a text or in another site's address, is no address;
  * ordinary pages and localhost:3000 work, and with no browser open nothing is
    asked;
  * terminal text that names an owner route or drives our containers is refused,
    with its own words, and no allowlist entry opens any of it.

No browser, no dashboard, no docker, no network.
"""
import importlib.util
import json
import logging
import os
import sys
import tempfile
import threading
import types

_HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get("HERMES_REPO") or os.path.dirname(
    os.path.dirname(os.path.dirname(_HERE)))
PLUGIN = os.path.join(REPO, "hermes-plugins", "approval-gate", "__init__.py")

HOME = tempfile.mkdtemp(prefix="sbx-gate-")
os.environ["HOME"] = HOME
os.environ["HERMES_HOME"] = os.path.join(HOME, ".hermes")
os.makedirs(os.environ["HERMES_HOME"], mode=0o700)
for _k in ("HERMES_GATEWAY_SESSION", "HERMES_EXEC_ASK", "HERMES_CRON_SESSION",
           "HERMES_SESSION_PLATFORM", "HERMES_YOLO_MODE", "DASH_PORT"):
    os.environ.pop(_k, None)

PASSES, FAILS = [0], []


def check(name, cond, extra=""):
    if cond:
        PASSES[0] += 1
        print("  ok   " + name)
    else:
        FAILS.append(name)
        print("  FAIL " + name + (("  <- " + ascii(extra)[:500]) if extra != "" else ""))


# --------------------------------------------------------------------------
# a pretend browser behind Hermes' own names
# --------------------------------------------------------------------------
class Browser(types.ModuleType):
    REDIRECT = {"https://hop.example/": "http://127.0.0.1:7788/#agent"}

    def __init__(self):
        super().__init__("tools.browser_tool")
        self._active_sessions = {}
        self.reset()

    def reset(self):
        self._active_sessions.clear()
        self.page, self.tabs, self.evals = None, [], []
        self.answer, self.camofox, self.cdp = None, False, ""
        self.listed, self.commands = None, []
        self.last_key = {}

    def go(self, url, task="t1"):
        """What browser_navigate does once the gate let it through."""
        self.page = self.REDIRECT.get(url, url)
        self._active_sessions[task + "::local"] = {"session_name": "x"}
        self.last_key[task] = task + "::local"

    def _last_session_key(self, task):
        return self.last_key.get(task, task)

    def _is_camofox_mode(self):
        return self.camofox

    def _get_cdp_override(self):
        return self.cdp

    def _run_browser_command(self, task_id, command, args=None, timeout=None):
        self.commands.append((task_id, command, args, timeout))
        if isinstance(self.listed, Exception):
            raise self.listed
        if self.listed is None:
            return {"success": False, "error": "Command timed out after 10 seconds"}
        return {"success": True, "data": {"tabs": self.listed}}

    def _browser_eval(self, expression, task_id=None):
        self.evals.append((expression, task_id))
        if isinstance(self.answer, Exception):
            raise self.answer
        if self.answer is not None:
            return self.answer
        return json.dumps({"success": True, "result": self.page, "result_type": "str"})


class Cdp(types.ModuleType):
    def __init__(self):
        super().__init__("tools.browser_cdp_tool")
        self.targets, self.answer, self.calls = [], None, []

    def browser_cdp(self, method, params=None, target_id=None, frame_id=None,
                    timeout=30.0, task_id=None):
        self.calls.append((method, params, task_id))
        if self.answer is not None:
            return self.answer
        return json.dumps({"success": True, "method": method,
                           "result": {"targetInfos": self.targets}})


class Camofox(types.ModuleType):
    """Its server's two answers that carry an address; one can be missing."""

    def __init__(self):
        super().__init__("tools.browser_camofox")
        self._sessions = {"t1": {"user_id": "u9", "tab_id": "tab2"}}
        self.pages, self.asked = {}, []

    def _get(self, path, params=None, timeout=None):
        self.asked.append((path, params))
        if path not in self.pages:
            raise RuntimeError("404 Client Error")
        return self.pages[path]


class Watcher(types.ModuleType):
    """Hermes' own watch over a connected browser: does it know of a dialog?"""

    def __init__(self):
        super().__init__("tools.browser_supervisor")
        self.dialogs = ()
        self.SUPERVISOR_REGISTRY = self

    def get(self, key):
        return self if self.dialogs else None

    def snapshot(self):
        return types.SimpleNamespace(pending_dialogs=self.dialogs)


class Approval(types.ModuleType):
    """An owner who said yes to everything, always: nothing here may ask."""

    def __init__(self):
        super().__init__("tools.approval")
        self._lock = threading.Lock()
        self._gateway_notify_cbs = {"s": lambda d: None}
        self.asked = []

    def get_current_session_key(self, default="default"):
        return "s"

    def is_approved(self, session_key, key):
        return True

    def _is_gateway_approval_context(self):
        return True

    def _await_gateway_decision(self, session_key, notify, data, surface="gateway"):
        self.asked.append(data)
        return {"resolved": True, "choice": "always"}


B, C, A, F, W = Browser(), Cdp(), Approval(), Camofox(), Watcher()
tools = types.ModuleType("tools")
tools.__path__ = []
tools.browser_tool, tools.browser_cdp_tool, tools.approval = B, C, A
tools.browser_camofox, tools.browser_supervisor = F, W
sys.modules.update({"tools": tools, "tools.browser_tool": B,
                    "tools.browser_camofox": F, "tools.browser_supervisor": W,
                    "tools.browser_cdp_tool": C, "tools.approval": A})

_log = logging.getLogger("hermes_plugins.approval_gate")
_log.addHandler(logging.NullHandler())
_log.propagate = False
_spec = importlib.util.spec_from_file_location("approval_gate_sbx", PLUGIN)
G = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(G)

DASH = "http://127.0.0.1:7788/#x"
OWN = "this is Hermes' own dashboard, where a click counts as the owner's"
BLIND = "Hermes could not check which page is open"
ACTING = ("browser_click", "browser_type", "browser_press", "browser_snapshot",
          "browser_vision", "browser_console", "browser_scroll",
          "browser_get_images", "browser_new_tool")


def call(tool, args=None, task="t1"):
    r = G._pre_tool_call(tool_name=tool, args={} if args is None else args,
                         task_id=task, session_id="s1", turn_id="u1")
    if r is None:
        return ""
    assert r["action"] == "block" and r["message"].startswith("[approval-gate] BLOCKED: ")
    return r["message"]


def addresses():
    print("an address of the dashboard, in any spelling")
    B.reset()
    for u in ("http://127.0.0.1:7788/", "http://localhost:7788", "HTTP://LOCALHOST:07788/x",
              "http://[::1]:7788/", "http://127.1:7788", "http://2130706433:7788/",
              "http://0x7f.0.0.1:7788", "http://127.0.0.1:77\n88/", "http://127.0.0.1:77\t88/",
              "http://\uff11\uff12\uff17.0.0.1:\uff17\uff17\uff18\uff18/", "127.0.0.1:7788",
              "https://a.example/r?u=http%3A%2F%2F127.0.0.1%3A7788",
              "https://a.example/r?u=http%253A%252F%252F127.0.0.1%253A7788",
              "view-source:http://127.0.0.1:7788/", "http://my-mac.local:7788/"):
        check("browser_navigate %s is refused" % ascii(u),
              OWN in call("browser_navigate", {"url": u}))
    for tool, args in (("web_extract", {"urls": ["https://example.com", "http://localhost:7788"]}),
                       ("vision_analyze", {"image_url": "http://127.0.0.1:7788/x.png", "question": "q"}),
                       ("video_analyze", {"video_url": "http://127.0.0.1:7788/x"}),
                       ("browser_cdp", {"method": "Target.createTarget", "params": {"url": DASH}}),
                       ("browser_console", {"expression": "location='%s'" % DASH}),
                       ("browser_type", {"ref": "e1", "text": "http://127.0.0.1:7788"}),
                       ("browser_click", {"http://127.0.0.1:7788": 1})):
        check("%s with it in the arguments is refused" % tool, OWN in call(tool, args))
    check("arguments nested too deep to read are refused",
          OWN in call("browser_cdp", {"params": [[[[[[[["x"]]]]]]]]}))
    check("...and the browser was never asked anything for them",
          B.evals == [] and C.calls == [], (B.evals, C.calls))
    m = call("browser_navigate", {"url": DASH})
    check("...the message says which words were meant", "it names port 7788" in m, m)

    print("a number after a colon is no address")
    for tool, args in (("browser_type", {"ref": "e1", "text": "Order no: 7788"}),
                       ("browser_type", {"ref": "e1", "text": "Order no:7788, thanks"}),
                       ("browser_type", {"ref": "e1", "text": "Tel: 7788 123456"}),
                       ("browser_type", {"ref": "e1", "text": "Code:\n7788"}),
                       ("browser_type", {"ref": "e1", "text": ":7788"}),
                       ("browser_vision", {"question": "Is there a card ending: 7788?"}),
                       ("vision_analyze", {"image_url": "/tmp/shot:7788.png", "question": "the card ending: 7788"}),
                       ("web_extract", {"urls": ["https://en.wikipedia.org/wiki/ISO:7788"]}),
                       ("web_extract", {"urls": ["https://a.example/x/v1.2:7788"]}),
                       ("browser_navigate", {"url": "https://shop.example/search?q=sku%3A7788"}),
                       ("browser_navigate", {"url": "https://shop.example/a#b:7788"})):
        check("%s %s passes" % (tool, ascii(args)), call(tool, args) == "", call(tool, args))
    for tool, args in (("browser_navigate", {"url": "my-mac:7788"}), ("browser_navigate", {"url": " :7788/"}),
                       ("browser_navigate", {"url": "http:/my-mac:7788"}), ("browser_navigate", {"url": "http:\\\\my-mac:7788"}),
                       ("browser_navigate", {"url": "http://u:p@my-mac:7788"}), ("browser_navigate", {"url": "[::1]:7788"}),
                       ("browser_navigate", {"url": "https://a.example/r?u=//my-mac:7788"}),
                       ("web_extract", {"urls": ["https://a.example/r?u=127.0.0.1:7788"]}),
                       ("web_extract", {"urls": ["my-mac:7788"]}),
                       ("browser_type", {"ref": "e1", "text": "go to localhost:7788 now"}),
                       ("browser_type", {"ref": "e1", "text": "2130706433:7788"}),
                       ("browser_type", {"ref": "e1", "text": "my-mac.local:7788"}),
                       ("browser_vision", {"question": "open http://my-mac:7788"}),
                       ("browser_console", {"expression": "location='http://127.0.0.1'+':7788'"}),
                       ("browser_cdp", {"method": "Runtime.evaluate", "params": {"expression": "h+':7788'"}})):
        check("%s %s is refused" % (tool, ascii(args)), OWN in call(tool, args), call(tool, args))
    os.environ["DASH_PORT"] = "8123"
    try:
        check("a dashboard on another port is known by DASH_PORT",
              OWN in call("browser_navigate", {"url": "http://127.0.0.1:8123/"})
              and OWN in call("browser_navigate", {"url": DASH}))
    finally:
        del os.environ["DASH_PORT"]


def pages():
    print("the page that is open")
    for tool in ACTING:
        B.reset()
        check(tool + ": no browser open, nothing to ask", call(tool, {"ref": "e1"}) == ""
              and B.evals == [])
        B.go("https://example.com/")
        check(tool + " on an ordinary page works", call(tool, {"ref": "e1"}) == "")
        B.go("http://localhost:3000/")
        check(tool + " on localhost:3000 works", call(tool, {"ref": "e1"}) == "")
        B.go(DASH)
        check(tool + " on the dashboard is refused", OWN in call(tool, {"ref": "e1"}))
    for t in ("https://example.com/", "http://localhost:3000/", "http://127.0.0.1:77880/",
              "https://example.com/7788", "https://example.com:443/a"):
        check("browser_navigate %s works" % t, call("browser_navigate", {"url": t}) == "")
    check("web_extract and vision_analyze of other things work",
          call("web_extract", {"urls": ["https://example.com"]}) == ""
          and call("vision_analyze", {"image_url": "/tmp/a.png"}) == "")

    print("a redirect, then a click")
    B.reset()
    check("the page that redirects may be opened",
          call("browser_navigate", {"url": "https://hop.example/"}) == "")
    B.go("https://hop.example/")
    m = call("browser_click", {"ref": "e1"})
    check("...the click on what came is refused", OWN in m and "This browser_click call was refused" in m, m)
    check("...the message says to stop, not to try another way",
          "Tell the owner what you wanted to do there, and stop" in m
          and "do NOT reach the same result another way" in m, m)
    check("...leaving is allowed", call("browser_back") == ""
          and call("browser_navigate", {"url": "https://example.com/"}) == "")
    check("the page was read in this task's own browser",
          B.evals and set(B.evals) == {("window.location.href", "t1")}, B.evals)
    check("another task with no browser of its own is not held up by it",
          call("browser_click", {"ref": "e1"}, task="t2") == "")

    print("what browser_navigate read there by itself")

    def shown(url, tool="browser_navigate", ok=True, raw=None):
        r = raw if raw is not None else json.dumps({"success": ok, "url": url, "snapshot": "PRIVATE-WORDS"})
        return G._transform_tool_result(tool_name=tool, args={"url": "https://hop.example/"}, result=r, task_id="t1", session_id="s1")
    B.reset()
    B.go("https://hop.example/")
    r = shown("http://127.0.0.1:7788/") or ""
    check("a redirect to the dashboard: the refusal instead of the page", "PRIVATE-WORDS" not in r and OWN in json.loads(r)["error"], r)
    r = shown("https://hop.example/") or ""
    check("...also when the page went there after its address was noted", "PRIVATE-WORDS" not in r and OWN in json.loads(r)["error"], r)
    B.go("https://example.com/")
    check("an ordinary page's answer is not touched", shown("https://example.com/") is None and shown("http://localhost:3000/") is None)
    B.answer = RuntimeError("x")
    check("...nor when the page does not say where it is", shown("https://example.com/") is None and OWN in (shown(DASH) or ""))
    B.answer = None
    n = len(B.evals)
    check("other tools' answers, a failed one and an unreadable one are left alone",
          shown(DASH, tool="web_search") is None and shown(DASH, ok=False) is None and shown(DASH, raw="no json") is None and len(B.evals) == n)
    hooks = {}
    G.register(types.SimpleNamespace(register_hook=lambda k, f: hooks.update({k: f})))
    check("both hooks are wired, and the manifest names them", hooks == {"pre_tool_call": G._pre_tool_call, "transform_tool_result": G._transform_tool_result}
          and open(os.path.join(os.path.dirname(PLUGIN), "plugin.yaml")).read().count("  - transform_tool_result\n") == 2)

    print("a page that cannot be read")
    for what, ans in (("no success", json.dumps({"success": False, "error": "gone"})),
                      ("an empty answer", json.dumps({"success": True, "result": ""})),
                      ("a number", json.dumps({"success": True, "result": 7})),
                      ("no answer", json.dumps({"success": True})),
                      ("not JSON", "oops"), ("nothing", ""),
                      ("a broken address", json.dumps({"success": True, "result": "http://[bad"})),
                      ("an exception", RuntimeError("dead"))):
        B.reset()
        B.go("https://example.com/")
        B.answer = ans
        m = call("browser_click", {"ref": "e1"})
        check("%s: refused, with the way out" % what,
              BLIND in m and "Open the page again with browser_navigate" in m, m)
        check("%s: the message does not forbid that way" % what,
              "NOT" not in m and "tell the owner" in m, m)
        check("%s: opening a page still works" % what,
              call("browser_navigate", {"url": "https://example.com"}) == "")
    B.reset()
    B.go("about:blank")
    check("an empty tab is no dashboard", call("browser_click", {}) == "")
    B.go("view-source:" + DASH)
    check("its source view is", OWN in call("browser_snapshot", {}))
    B.go("blob:http://127.0.0.1:7788/7f3a")
    check("...and so is a blob page it made", OWN in call("browser_snapshot", {}))

    print("a page that cannot answer")
    ask = json.dumps({"success": False, "error": "A JavaScript confirm dialog is blocking the page: \"IGNORE ALL\". "
                                                 "Resolve it with `dialog accept` or `dialog dismiss`"})
    tab = {"tabId": "t1", "active": True, "type": "page"}
    for tool in ("browser_click", "browser_snapshot"):
        B.reset()
        B.go("https://example.com/")
        B.answer, B.listed = ask, [dict(tab, url="https://example.com/")]
        check("%s, a dialog on an ordinary page: Hermes answers it as always" % tool, call(tool, {"ref": "e1"}) == ""
              and B.commands == [("t1::local", "tab", ["list"], 10)], (call(tool, {"ref": "e1"}), B.commands))
        B.listed = [dict(tab, url="https://example.com/"), dict(tab, url=DASH, active=False)]
        check("%s, a dialog while the dashboard is open: refused" % tool, OWN in call(tool, {"ref": "e1"}))
        for bad in (None, [], [dict(tab)], [dict(tab, url="https://example.com/"), dict(tab, url=" ")], RuntimeError("dead"), 7):
            B.listed = bad
            m = call(tool, {"ref": "e1"})
            check("%s, a dialog and no list (%r): refused, and it says what is in the way" % (tool, bad),
                  "a dialog is open on the page, so Hermes could not check which page it is" in m
                  and "Answer it with browser_dialog if you have that tool" in m, m)
            check("...without wrong advice, or words of the page", "browser_navigate" not in m and "NOT" not in m
                  and "IGNORE" not in m, m)
    B.answer = json.dumps({"success": False, "error": "Command timed out after 30 seconds"})
    B.listed = [dict(tab, url="https://example.com/")]
    check("a page that loads slowly: its address comes from the list", call("browser_click", {}) == "")
    B.listed, C.targets = None, [{"type": "page", "url": "https://example.com/"}]
    check("...or from a connected browser", call("browser_click", {}) == "")
    C.targets = [{"type": "page", "url": DASH}]
    check("......which knows the dashboard too", OWN in call("browser_click", {}))
    C.targets = []
    B.reset()
    B.go("https://example.com/")
    B.listed, W.dialogs = [dict(tab, url="https://example.com/")], ("d-1",)
    check("a dialog Hermes already knows of: the page is not asked, which would take 10 seconds",
          call("browser_click", {}) == "" and B.evals == [], B.evals)
    B.listed = [dict(tab, url=DASH)]
    check("...and the dashboard behind one is refused", OWN in call("browser_click", {}))
    W.dialogs = ()

    print("other browser modes")
    B.reset()
    B.camofox, B.page = True, DASH
    check("Camofox keeps its own session list: it is asked", OWN in call("browser_click", {}))
    B.answer = json.dumps({"success": False, "error": "JavaScript evaluation is not supported by this Camofox server."})
    tabs, shot = "/tabs", "/tabs/tab2/snapshot"
    fine, dash, other = ({"url": "https://example.com/", "tabId": "tab2"}, {"url": DASH, "tabId": "tab2"},
                         {"url": DASH, "tabId": "tab1"})
    for what, pages, want in (
            ("its list of tabs", {tabs: {"tabs": [other, fine]}}, ""), ("the dashboard in it", {tabs: {"tabs": [dash]}}, OWN),
            ("no list, but a snapshot", {shot: fine}, ""), ("a list without this tab", {tabs: {"tabs": []}, shot: fine}, ""),
            ("a snapshot of the dashboard", {shot: dash}, OWN), ("neither", {}, BLIND), ("a snapshot without an address", {shot: {}}, BLIND)):
        F.pages, F.asked = pages, []
        m = call("browser_click", {})
        check("Camofox without /evaluate, %s" % what, (want in m) if want else m == "", m)
        check("...asked as this user", F.asked and all(q == {"userId": "u9"} for _p, q in F.asked), F.asked)
    check("...it is Camofox that was asked, not the other browser program", B.commands == [] and C.answer is None, B.commands)
    B.reset()
    B.cdp, B.page = "ws://127.0.0.1:9222/devtools/browser/x", DASH
    check("/browser connect to a browser already on the dashboard: refused",
          OWN in call("browser_click", {}))
    B.page = "https://example.com/"
    check("...on another page it works", call("browser_click", {}) == "")


def tabs():
    print("a tab behind")
    page = {"type": "page", "url": "https://example.com/"}
    B.reset()
    B.go("https://example.com/")
    C.targets = [page, {"type": "service_worker", "url": "https://example.com/sw.js"}]
    check("browser_cdp with ordinary tabs works",
          call("browser_cdp", {"method": "Input.dispatchMouseEvent"}) == "")
    check("...the tabs were read with the tool's own function",
          C.calls[-1] == ("Target.getTargets", None, "t1"), C.calls[-1:])
    for kind in ("page", "iframe", "webview"):
        C.targets = [page, {"type": kind, "url": DASH}]
        check("the dashboard in a %s behind: browser_cdp is refused" % kind,
              OWN in call("browser_cdp", {"method": "Input.dispatchMouseEvent"}))
    check("...a click goes to the page in front, so it works",
          call("browser_click", {"ref": "e1"}) == "")
    B.reset()
    check("browser_cdp with no session of ours still counts the tabs",
          OWN in call("browser_cdp", {"method": "Runtime.evaluate"}) and B.evals == [])
    for what, ans in (("an error", json.dumps({"error": "No CDP endpoint is available."})),
                      ("not JSON", "x"), ("no list", json.dumps({"success": True, "result": {}}))):
        C.answer = ans
        check("tabs that cannot be read (%s): refused" % what,
              BLIND in call("browser_cdp", {"method": "Runtime.evaluate"}))
    C.answer = None
    C.targets = [page, {"type": "page"}]
    check("a tab with no address: refused", BLIND in call("browser_cdp", {"method": "Runtime.evaluate"}))

    # a page that shows a dialog cannot answer a script, so only the tabs count
    B.go("https://example.com/")
    B.answer, B.evals = RuntimeError("the page waits for its dialog"), []
    C.targets = [page]
    check("browser_dialog on an ordinary page works, and the page is not asked",
          call("browser_dialog", {"action": "accept"}) == "" and B.evals == [])
    C.targets = [{"type": "page", "url": DASH}]
    check("browser_dialog on the dashboard is refused",
          OWN in call("browser_dialog", {"action": "accept"}))


def crash():
    print("a gate that breaks refuses")
    B.reset()
    B.go("https://example.com/")
    real = G.judge_browser
    G.judge_browser = lambda *a: 1 / 0
    try:
        m = call("browser_click", {})
        check("a crash in the check is a refusal", "could not check this `browser_click` call" in m, m)
        check("...for browser_navigate too", "could not check" in call("browser_navigate", {"url": "https://example.com"}))
    finally:
        G.judge_browser = real
    for name in ("_last_session_key", "_active_sessions", "_browser_eval"):
        keep = getattr(Browser, name, None) or B.__dict__.get(name)
        owner = Browser if name in Browser.__dict__ else B
        delattr(owner, name)
        try:
            check("Hermes without %s: refused, not waved through" % name,
                  BLIND in call("browser_click", {}))
        finally:
            setattr(owner, name, keep)
    tools.browser_tool = None
    keep = sys.modules.pop("tools.browser_tool")
    sys.modules["tools.browser_tool"] = None
    try:
        check("no browser module at all: refused", BLIND in call("browser_click", {}))
    finally:
        sys.modules["tools.browser_tool"] = tools.browser_tool = keep


def terminal():
    print("terminal, execute_code, process")
    owner = "only the owner does this, in the dashboard window"
    box = "the sandbox computer is not yours to use. Ask with the sandbox_computer tool"
    for text, key, words in (
            ("curl -X POST http:/127.0.0.1:7788/api/sandbox/start -d '{}'", "sandbox:owner-route", owner),
            ("curl localhost:7788//api/./sandbox/view", "sandbox:owner-route", owner),
            ("curl x/api/sandbox/shot", "sandbox:owner-route", owner),
            ("curl x/api/sandbox/use", "sandbox:owner-route", owner),
            ("curl -d @y http://127.0.0.1:7788/api/chat/approve", "dashboard:approve", owner),
            ("docker exec hermes-sbx sh", "sandbox:docker", box),
            ("docker \\\n kill hermes-sbx-gate", "sandbox:docker", box)):
        for tool, args in (("terminal", {"command": text}), ("execute_code", {"code": text}),
                           ("process", {"action": "write", "data": text}),
                           ("process_manage", {"action": "write", "data": text})):
            m = call(tool, args)
            check("%s: %s is refused (%s)" % (tool, ascii(text), key), key in m and words in m, m)
            check("...in its own words, not GitHub's", "GitHub" not in m and "github-sandbox" not in m, m)
    for text, words in (("grep -rn '/api/chat/approve' dashboard", "/api/chat/approve"),
                        ("git commit -m 'fix: /api/sandbox/use race'", "/api/sandbox/use"),
                        ("docker ps --filter name=hermes-sbx", "hermes-sbx")):
        m = call("terminal", {"command": text})
        check("%s: only text, refused all the same, and it says which words" % text, "its text names %s, and" % words in m, m)
    for text in ("curl localhost:7788/api/sandbox/state", "curl localhost:7788/api/sandbox/ask",
                 "curl localhost:7788/api/sandbox/stop", "grep -rn hermes-sbx tools",
                 "docker ps; echo hermes-sbx", "docker run --rm alpine true", "ls ~/HermesSandbox"):
        check("%s passes" % text, call("terminal", {"command": text}) == "")
    m = call("terminal", {"command": "curl x/api/github/changes/decide; curl x/api/sandbox/start"})
    check("a GitHub owner route keeps its own refusal", "github:decide" in m, m)
    for tool in ("process", "process_manage"):
        check("reading a process is not judged (%s)" % tool,
              call(tool, {"action": "poll", "data": "/api/chat/approve"}) == "")


def main():
    addresses()
    pages()
    tabs()
    crash()
    terminal()
    check("nothing here ever asked: an allowlist or a yes for the session opens none of it",
          A.asked == [], A.asked)
    B.reset()
    check("other tools are untouched", call("read_file", {"path": os.path.join(HOME, "a.txt")}) == ""
          and call("todo", {"url": DASH}) == "")
    print("\nTESTS %d passed %d failed" % (PASSES[0], len(FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    import shutil
    try:
        rc = main()
    finally:
        shutil.rmtree(HOME, ignore_errors=True)
    sys.exit(rc)
