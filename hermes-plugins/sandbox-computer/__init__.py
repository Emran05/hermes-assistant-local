"""sandbox-computer — the agent's one way to ask for the sandbox computer.

The sandbox computer is a throwaway machine (two containers) with a web browser
of its own; the DASHBOARD runs it (dashboard/aux_sandbox.py). This plugin gives
the agent one tool, `sandbox_computer(goal)`, and the tool never starts
anything and never sees a result:

  * dashboard chat: it raises one approval card that shows exactly the goal. The
    start happens in the dashboard itself, in hermes_rpc._Approvals._forward,
    after serve confirmed that this one card was approved (SANDBOX_HOOK). A
    request that merely claims a yes therefore starts nothing.
  * Telegram: the goal is handed to the dashboard, where it waits on the Agent
    page for the owner's own click.
  * everything else (`hermes -z`, cron, a subagent, a canned auto-answer, the
    interactive CLI) has nobody to ask, so it is refused.

The card is always fresh. It does NOT go through approval-gate's `_ask()`, which
skips the card for a key in `command_allowlist` or one approved for the session:
"session" and "always" count as one yes here, and nothing is stored.

What comes back is one of the fixed sentences below, filled with whole numbers
at most. No word from the sandbox, no address and no result ever reaches the
agent through this tool; the owner reads the result on the Agent page.

Without a valid setup.json (tools/sandbox.sh setup writes it) nothing is
registered: no tool, no prompt text.

`_truthy`, `_AUTO_ANSWERS`, `_APPROVING` and `_gateway_surface` are COPIES of
approval-gate's (one plugin cannot import another by name);
tools/tests/unit/t_sbx_plugin.py compares them: change both or neither. Private
Hermes names to re-verify on every upgrade: tools.approval
`_await_gateway_decision`, `_gateway_notify_cbs`, `_lock`,
`_is_gateway_approval_context`; tools.terminal_tool `_get_approval_callback`;
gateway.session_context `get_session_env` with HERMES_SESSION_SOURCE ("hub" is
the dashboard chat) and HERMES_SESSION_PLATFORM.

Stdlib only; Hermes' modules are imported inside the functions, so the file
loads, and unit-tests, anywhere. It never logs the goal.
"""

import importlib.util
import json
import logging
import os
import sys
import urllib.request

logger = logging.getLogger("hermes_plugins.sandbox_computer")

TOOL = "sandbox_computer"
KEY = "sandbox-computer"             # the one pattern key, and the Trust class

SCHEMA = {
    "name": TOOL,
    "description": "Ask the owner to let a separate throwaway computer with a web browser work on one goal. "
                   "It cannot see files, messages or this conversation, so put everything it needs into the goal. "
                   "You get only its status back; the owner reads the result. Call without goal to read the status.",
    "parameters": {"type": "object", "properties": {"goal": {
        "type": "string", "maxLength": 200,
        "description": "The whole task in one or two sentences, on one line. Name the site, not a full address. "
                       "No private details."}}},
}

# What the card says under the goal.
CARD = ("Sandbox computer. A throwaway computer with a web browser works on this goal alone, "
        "for up to 60 steps or 20 minutes. Websites can see the goal's words.")

SAY_YES = "Approved. It starts when this reply ends. The owner sees it on the Agent page."
SAY_NO = ("The owner said no, or it was already asked for in this turn. "
          "Do not ask again in this turn.")
SAY_WAITS = "The owner has to start it. It waits for one hour on the Mac: Agent page, activity panel, Screen. You are done."
SAY_NOT_NOW = "It cannot be asked for now. You are done."
SAY_OWNER = "Only the owner can start this, from the dashboard."
SAY_OFF = "The sandbox computer is not set up."
SAY_SECRET = "The goal looks like it holds a password or key."
SAY_SILENT = "The dashboard does not answer."

_DASH = "http://127.0.0.1:7788"      # loopback, never a setting
_HTTP_S = 3
_HTTP_MAX = 65536


# --------------------------------------------------------------------------
# the dashboard's own module: the setup record and the one goal check
# --------------------------------------------------------------------------
_BOX = None


def _box():
    """dashboard/sandbox_box.py of the checkout this plugin is linked from, or
    None. Loaded by path: this process has no dashboard on its import path."""
    global _BOX
    if _BOX is None:
        root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.realpath(__file__))))
        name = "hermes_sandbox_box"
        try:
            spec = importlib.util.spec_from_file_location(
                name, os.path.join(root, "dashboard", "sandbox_box.py"))
            mod = importlib.util.module_from_spec(spec)
            sys.modules[name] = mod
            spec.loader.exec_module(mod)
            _BOX = mod
        except Exception as e:
            sys.modules.pop(name, None)
            logger.warning("sandbox-computer: sandbox_box.py did not load (%s)",
                           type(e).__name__)
    return _BOX


def _set_up():
    try:
        return _box().read_setup() is not None
    except Exception:
        return False


def _secret(goal):
    """Would Hermes' redactor change the goal? Then the card, which serve
    redacts the same way, could not show it whole. Cannot tell counts as yes."""
    try:
        from agent.redact import redact_sensitive_text
        return redact_sensitive_text(goal, force=True) != goal
    except Exception:
        return True


# --------------------------------------------------------------------------
# who is asking
# --------------------------------------------------------------------------
# ---- copied from hermes-plugins/approval-gate (see the module docstring) ----
def _truthy(name):
    return (os.environ.get(name) or "").strip().lower() in ("1", "true", "yes", "on")


_AUTO_ANSWERS = ("_subagent_auto_", "_bg_review_auto_")

_APPROVING = ("once", "session", "always", "approve")


def _gateway_surface(A, session_key):
    """The notify callback for this session when it is a live gateway/serve
    approval context, else None."""
    if _truthy("HERMES_CRON_SESSION"):
        return None                   # cron never has a listener (upstream rule)
    ctx = getattr(A, "_is_gateway_approval_context", None)
    try:
        gw = bool(ctx()) if callable(ctx) else _truthy("HERMES_GATEWAY_SESSION")
    except Exception:
        gw = False
    if not (gw or _truthy("HERMES_EXEC_ASK")):
        return None
    lock = getattr(A, "_lock", None)
    cbs = getattr(A, "_gateway_notify_cbs", None)
    if lock is None or not isinstance(cbs, dict):
        return None
    with lock:
        return cbs.get(session_key)
# ---- end of the copy ----


def _watched():
    """False on a thread whose approval callback is a canned answer (a
    delegate_task subagent, the background review): nobody reads its cards."""
    try:
        from tools.terminal_tool import _get_approval_callback
        cb = _get_approval_callback()
    except Exception:
        return True                   # no such registry: the surface decides
    return not getattr(cb, "__name__", "").startswith(_AUTO_ANSWERS)


def _surface():
    """("hub" | "telegram", approval module, session key, notify) or None."""
    from gateway.session_context import get_session_env
    from tools import approval as A
    session_key = A.get_current_session_key()
    notify = _gateway_surface(A, session_key)
    if notify is None or not _watched():
        return None
    if get_session_env("HERMES_SESSION_SOURCE", "") == "hub":
        return "hub", A, session_key, notify
    if str(get_session_env("HERMES_SESSION_PLATFORM", "") or "").strip().lower() == "telegram":
        return "telegram", A, session_key, notify
    return None


def _ask_owner(A, session_key, notify, goal):
    """One fresh card in the dashboard. True only for an approving answer to
    it; a timeout, a card that could not be shown or an error is a no."""
    try:
        got = A._await_gateway_decision(session_key, notify, {
            "command": goal,
            "description": CARD,
            "pattern_key": KEY,
            "pattern_keys": [KEY],
            "allow_permanent": False,
        }, surface="gateway")
        if not got.get("resolved") or got.get("notify_failed"):
            return False
        choice = got.get("choice")
        return isinstance(choice, str) and choice in _APPROVING
    except Exception as e:
        logger.warning("sandbox-computer: the card failed (%s)", type(e).__name__)
        return False


# --------------------------------------------------------------------------
# the dashboard, over loopback
# --------------------------------------------------------------------------
class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


def _http(path, body=None):
    """The JSON object a 200 carries, else None. No proxy, no redirect, no
    Origin header (the dashboard refuses a foreign one, and this is no page)."""
    try:
        req = urllib.request.Request(_DASH + path)
        if body is not None:
            req.data = json.dumps(body).encode("utf-8")
            req.add_header("Content-Type", "application/json")
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())
        with opener.open(req, timeout=_HTTP_S) as r:
            if r.status != 200:
                return None
            got = json.loads(r.read(_HTTP_MAX + 1)[:_HTTP_MAX].decode("utf-8"))
        return got if isinstance(got, dict) and got.get("ok") is True else None
    except Exception:
        return None


def _n(v):
    return v if type(v) is int and 0 <= v < 10 ** 6 else None


def _status():
    got = _http("/api/sandbox/state")
    if got is None:
        return SAY_SILENT
    state, step, of, secs = (got.get("state"), _n(got.get("step")),
                             _n(got.get("steps_max")), _n(got.get("seconds")))
    if state in ("running", "waiting"):
        return ("Working: step %d of %d." % (step, of)
                if step is not None and of is not None else "Working.")
    if state in ("queued", "starting"):
        return "Waiting to start."
    if state == "finished" and got.get("result_open") is True:       # the owner's page says "Stopped" too
        return "Stopped. The owner has the result."
    if state == "finished":
        return ("Finished after %d steps, %d seconds. The owner has the result." % (step, secs)
                if step is not None and secs is not None
                else "Finished. The owner has the result.")
    if state in ("stopping", "stopped", "limit", "stuck"):
        return "Stopped."
    if state == "failed":
        return "Failed."
    if state in ("ready", "off", "stale", "noengine"):
        return "Nothing has run."
    return SAY_SILENT


# --------------------------------------------------------------------------
# the tool
# --------------------------------------------------------------------------
def _request(goal):
    if not _set_up():                 # removed since this process started
        return SAY_OFF
    goal, why = _box().check_goal(goal, "tool")
    if goal is None:
        return why
    if _secret(goal):
        return SAY_SECRET
    where = _surface()
    if where is None:
        return SAY_OWNER
    kind, A, session_key, notify = where
    if kind == "hub":
        return SAY_YES if _ask_owner(A, session_key, notify, goal) else SAY_NO
    return SAY_WAITS if _http("/api/sandbox/ask", {"goal": goal}) else SAY_NOT_NOW


def handler(args=None, **_):
    goal = args.get("goal") if isinstance(args, dict) else None
    try:
        say = _status() if goal is None else _request(goal)
    except Exception as e:
        logger.warning("sandbox-computer: refused (%s)", type(e).__name__)
        say = SAY_OWNER
    return json.dumps({"status": say})


def register(ctx):
    if not _set_up():
        logger.info("sandbox-computer: not set up, nothing registered")
        return
    ctx.register_tool(TOOL, KEY, SCHEMA, handler)
