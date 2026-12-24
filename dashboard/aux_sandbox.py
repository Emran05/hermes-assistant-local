"""The sandbox computer: one session at a time, its loop and its routes.

exec'd into server.py's globals like every aux module. sandbox_box.py holds
everything about containers, the checks and the words for the model; this file
decides who may start a session, drives it, and shows it.

What this file promises:
  * One function says whether a session may start (_sbx_refusal). It runs when
    Start is pressed and again, complete, under _EV_LOCK when an approved goal
    has waited for its chat reply.
  * Pages, pictures, the goal, notes and results live in this process only. On
    disk: last.json (a state and four numbers) and the recorder's counts. A log
    line holds the name of an error's type, never its text.
  * No request waits for docker or for the model. A worker does that work.
  * Every session ends in _sbx_finish(), the same way each time.
  * Names of other modules are looked up when they are needed (_sbx_g). One
    that is missing closes the way it guards, it never raises.

Threads of one session: the worker (_sbx_session), a watch that ends it when a
limit is reached (_sbx_watch), the two readers inside Computer, and one short
helper for each model answer. The first reason to end wins (_sbx_cut).
"""
import base64
import collections
import contextlib as _sbx_ctx
import json
import os
import re
import secrets
import socket
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import sandbox_box as _sbx_box

_SBX_LOCK = threading.RLock()           # short: never held during docker, model or network
_SBX_SWEEP = threading.Lock()           # one sweep at a time, and none while a session starts
_SBX = {"s": None, "ask": None, "run": 0, "starts": [], "ended": None, "dismissed": None,
        "stale": None, "out": 0.0}
_SBX_SHOTS = collections.OrderedDict()  # number -> (time, png bytes)
_SBX_SHOT_N = [0]
_SBX_ENGINE = {"lock": threading.Lock(), "at": None, "up": False}
_SBX_AGAIN_S = 30                       # how often we look again for a container that would not go
_SBX_LATER_S = 600                      # and how often after its own time is over
_SBX_RUNNING = ("queued", "starting", "running", "waiting", "stopping")
_SBX_USABLE = ("finished", "limit", "stuck")
_SBX_STAGE = {"model": "Waking the model", "gate": "Starting the computer", "screen": "Starting the computer",
              "again": "The first start failed. Trying once more",
              "browser": "Starting the browser", "controls": "Starting the controls"}
_SBX_FROM = {"page": "Started from this page", "chat": "Started from a chat",
             "request": "Started from a waiting request"}
_SBX_REASON = {"private": "not public", "name": "not a public name", "port": "not a web port",
               "form": "not a web address", "busy": "too many at once", "sites": "too many sites",
               "no such site": "no such site", "no answer": "no answer"}
_SBX_SAY = {
    "engine": "OrbStack stopped, so the session ended.",
    "engine_off": "OrbStack is not running.",
    "docker": "Docker did not answer in time. Try again, or restart OrbStack.",
    "name": "Another sandbox computer is running.",
    "guard": "The connection guard did not start. Try again.",
    "nets": "Your VPN has too many networks for the connection guard. Turn it off and try again.",
    # the part that failed, after a second try (sandbox_box.Computer.start)
    "box": "The sandbox did not start, twice. Try again later.",
    "screen": "The screen did not start, twice. Try again later.",
    "bus": "The message bus did not start, twice. Try again later.",
    "window": "The window manager did not start, twice. Try again later.",
    "relay": "The way to the connection guard did not start, twice. Try again later.",
    "browser": "The browser did not start, twice. Try again later.",
    "controls": "The controls did not start, twice. Try again later.",
    "wrong": "The sandbox did not start as expected, so it was removed.",
    "part": "A part of the sandbox computer stopped.",
    "room": "The sandbox computer ran out of room.",
    "data": "It used too much data.",
    "sites": "It contacted too many sites.",
    "wake": "The model did not start.",
    "gone": "The model stopped answering.",
    "changed": "The model changed during the session.",
    "memory": "Not enough free memory for the model right now.",
    "answers": "The model could not give a usable answer.",
    "slept": "Your Mac went to sleep, so the session ended.",
    "paused": "The agent was paused, so the session ended.",
    "restart": "The dashboard restarted, so the session ended.",
    "chat": "A chat reply is being written. Try again after it.",
    "recorder": "The Flight Recorder is not available, so it does not start.",
    "error": "It stopped because of an error in Hermes.",
}
_SBX_OWNER_ONLY = {"ok": False, "error": "owner_only", "message": "Only the dashboard window can do this."}
_SBX_NOTHING_DONE = ("You have not done anything yet. Work on the goal first, or use done again to say "
                     "why it cannot be done.")


# the clocks, by name so that a test can move them
def _sbx_mono():
    return time.monotonic()


def _sbx_wall():
    return time.time()


def _sbx_g(name, default=None):
    return globals().get(name, default)


def _sbx_log(what, e):
    print("[sandbox] %s: %s" % (what, type(e).__name__), file=sys.stderr, flush=True)


# ---------------------------------------------------------------- the session
class _SbxSession:
    def __init__(self, goal, source, state):
        self.goal, self.source, self.state = goal, source, state
        self.sid, self.n = secrets.token_hex(6), 0
        self.cut, self.over = threading.Event(), threading.Event()
        self.end = None                     # (state, sentence): the first reason wins
        self.stage, self.line = "model", ""
        self.t0m, self.t0w, self.t_end = _sbx_mono(), _sbx_wall(), None
        self.busy_at = None                 # the last finished step; None before the first look
        self.begun = self.used = self.live = self.drop = self.left = self.left_long = False
        self.setup = self.mid = self.comp = self.wire = None
        self.sees = self.see = True
        self.text_only = self.did = self.early = self.result_open = False
        self.step = self.calls = self.unusable = 0
        self.model_s = self.box_s = 0.0
        self.sites = _sbx_box.Sites()
        self.notes, self.history, self.steps = [], [], []
        self.last, self.shot, self.result = "", None, ""

    def seconds(self):
        return max(0, int((self.t_end if self.t_end is not None else _sbx_mono()) - self.t0m))

    def left_s(self):
        return _sbx_box.MAX_S - (_sbx_mono() - self.t0m)


class _SbxOver(Exception):
    """The session ends. args: state, sentence."""


def _sbx_running():
    """A session is there, from an approved goal that waits to the last removal."""
    s = _SBX["s"]
    return s is not None and s.state in _SBX_RUNNING


def _sbx_last_out_ts():
    """When a request last left this Mac through the sandbox, or None."""
    s = _SBX["s"]
    return max(_SBX["out"], s.sites.last_out if s else 0.0) or None


def _sbx_put(s, **kw):
    """Change what the page shows, unless the session is already ending."""
    with _SBX_LOCK:
        if s.end is None:
            for k, v in kw.items():
                setattr(s, k, v)


def _sbx_cut(s, state, why=""):
    """End this session. Only the first reason counts. Never blocks."""
    with _SBX_LOCK:
        if s.end is None and s.state in _SBX_RUNNING:
            s.end = (state, why)
            s.state = "stopping"
        wire = s.wire
    s.cut.set()
    _sbx_hangup(wire)


def _sbx_hangup(r):
    """End a model answer that is still being read: the reader wakes up at once."""
    with _sbx_ctx.suppress(Exception):
        r.fp.raw._sock.shutdown(socket.SHUT_RDWR)


# ---------------------------------------------------------------- setup and engine
def _sbx_setup():
    """setup.json when a session could use it, else None."""
    d = _sbx_box.read_setup()
    if d is None or d["proto"] != _sbx_box.PROTO or _SBX["stale"] == (d["image"], d["built_at"]):
        return None
    return d


def _sbx_engine():
    """Does OrbStack answer? Asked at most every 5 s, for at most 0.3 s."""
    e = _SBX_ENGINE
    if e["lock"].acquire(timeout=0.15):
        try:
            if e["at"] is None or _sbx_mono() - e["at"] >= 5:
                e["up"], e["at"] = _sbx_box.engine_up(limit=0.3), _sbx_mono()
        finally:
            e["lock"].release()
    return e["up"]


# ---------------------------------------------------------------- may it start?
def _sbx_secret(text):
    fn = _sbx_g("_ml_looks_secret")
    try:
        return bool(fn(text))
    except Exception:
        return True                         # no check, no start


def _sbx_never(goal):
    try:
        import permissions
        return permissions.decide({"pattern_key": "sandbox-computer", "pattern_keys": ["sandbox-computer"],
                                   "command": goal}).get("tier") == "never"
    except Exception as e:
        _sbx_log("trust", e)
        return False


def _sbx_starts():
    """Starts in the last 24 hours, or None when they cannot be counted."""
    fn = _sbx_g("recorder_count_local")
    n = fn("sbx-", "-start", _sbx_wall() - 86400) if callable(fn) else None
    if n is None or not callable(_sbx_g("recorder_record_local")):
        return None
    now = _sbx_mono()
    with _SBX_LOCK:
        _SBX["starts"] = [t for t in _SBX["starts"] if now - t < 86400]
        return max(n, len(_SBX["starts"]))


def _sbx_testing():
    return any(isinstance(d, dict) and d.get("running") for d in (_sbx_g("_EV_STATE"), _sbx_g("_PRO_STATE")))


def _sbx_goal(source, goal):
    return _sbx_box.check_goal(goal, "page" if source == "page" else "tool")


def _sbx_refusal(source, goal, own=None, in_chat=False):
    """May a session start now? None = yes, else (error, HTTP code, sentence).
    goal None = a waiting goal that is gone. `own`: the claim to look past.
    in_chat: asked from inside the chat turn it will wait for."""
    gone = goal is None and source == "request"
    if not gone and not isinstance(goal, str):
        return "bad_type", 400, "The goal must be text."
    if not _sbx_setup():
        return "off", 409, "Not set up."
    if gone:
        return "ask_gone", 409, "That request is no longer waiting."
    text, why = _sbx_goal(source, goal)
    if text is None:
        return "bad_goal", 400, why
    if source != "page" and _sbx_secret(text):
        return "secret", 400, "The goal looks like it holds a password or key."
    if _sbx_never(text):
        return "never", 403, "Your Trust settings do not allow it."
    starts = _sbx_starts()
    if starts is None:
        return "no_recorder", 503, _SBX_SAY["recorder"]
    if starts >= _sbx_box.MAX_DAY:
        return "day", 429, "Ten sessions in one day is the limit."
    if _SBX["ended"] is not None and _sbx_mono() - _SBX["ended"] < _sbx_box.GAP_S:
        return "gap", 429, "Wait a minute between two sessions."
    if agent_paused() or agent_pausing():
        return "paused", 409, "The agent is paused. Resume it first."
    if not in_chat and chat_jobs_active():
        return "chat", 409, _SBX_SAY["chat"]
    if _sbx_testing():
        return "test", 409, "A model test is running. Try again after it."
    if _sbx_running() and _SBX["s"] is not own:
        return "busy", 409, "A session is already running."
    return None


def _sbx_gate():
    """The evals and the drill check and claim under this lock too."""
    return _sbx_g("_EV_LOCK") or _sbx_ctx.nullcontext()


def _sbx_claim(source, goal, state, ask=None):
    """Check everything and take the one place, in one step. -> (session, None)
    or (None, refusal). `ask`: the id of a waiting goal, whose stored text counts."""
    with _sbx_gate():
        if ask is not None:
            with _SBX_LOCK:
                a = _SBX["ask"]
                goal = a["goal"] if a and secrets.compare_digest(a["id"].encode(), ask.encode("utf-8", "replace")) else None
        no = _sbx_refusal(source, goal, in_chat=state == "queued")
        if no:
            return None, no
        s = _SbxSession(_sbx_goal(source, goal)[0], source, state)
        with _SBX_LOCK:
            if _sbx_running():              # another request was faster
                return None, ("busy", 409, "A session is already running.")
            if ask is not None:
                if not _SBX["ask"] or _SBX["ask"]["id"] != ask:
                    return None, ("ask_gone", 409, "That request is no longer waiting.")
                _SBX["ask"] = None
            _SBX["run"] += 1
            s.n, _SBX["s"] = _SBX["run"], s
            _SBX_SHOTS.clear()
    return s, None


def _sbx_record(s, end, target, summary):
    try:
        r = recorder_record_local("sandbox_computer", target, kind="sandbox", reversible="no", source="dashboard",
                                  tool_call_id="sbx-%s-%s" % (s.sid, end), summary=summary)
        return isinstance(r, dict) and r.get("ok") is True
    except Exception as e:
        _sbx_log("recorder", e)
        return False


def _sbx_begin(s):
    """Count the start, then let the worker go. No record: False, no session."""
    ok = _sbx_record(s, "start", "Sandbox computer", {
        "page": "Started from the page", "chat": "Started from a chat"}.get(s.source, "Started from a waiting request"))
    if not ok:
        return False
    with _SBX_LOCK:
        s.begun, s.t0m, s.t0w = True, _sbx_mono(), _sbx_wall()
        _SBX["starts"].append(s.t0m)
        if s.end is None:
            s.state = "starting"
    threading.Thread(target=_sbx_session, args=(s,), name="sandbox", daemon=True).start()
    threading.Thread(target=_sbx_watch, args=(s,), name="sandbox-watch", daemon=True).start()
    return True


# ---------------------------------------------------------------- from a chat
def _sbx_card_approved(goal, job):
    """hermes_rpc calls this once, after the owner approved this goal's card.
    -> one sentence for the reply. Nothing starts before that reply has ended."""
    text, why = _sbx_goal("chat", goal)
    if text != goal:
        return "The sandbox computer does not start: " + (why or "The goal must be one plain line.")
    s, no = _sbx_claim("chat", goal, "queued")
    if no:
        return "The sandbox computer does not start: " + no[2]
    threading.Thread(target=_sbx_queue, args=(s, job), name="sandbox-queue", daemon=True).start()
    return "The sandbox computer starts when this reply ends."


def _sbx_queue(s, job):
    """Wait for the end of the chat turn, then ask everything again."""
    try:
        end = _sbx_mono() + _sbx_box.QUEUE_S
        while not job.get("done"):
            if s.cut.wait(0.2):
                break
            if _sbx_mono() >= end:
                raise _SbxOver("failed", _SBX_SAY["chat"])
        if s.cut.is_set():
            return _sbx_finish(s)
        if job.get("stop_requested") and job.get("ok"):
            raise _SbxOver("stopped", "")   # Stop came while the reply ended: the page says it
        if job.get("stopped") or not job.get("ok"):
            with _SBX_LOCK:                 # the turn did not end well: as if never asked
                if _SBX["s"] is s and s.end is None:
                    _SBX["s"] = None
                    return None
            return _sbx_finish(s)
        with _sbx_gate():
            no = _sbx_refusal("chat", s.goal, own=s)
            if no:
                raise _SbxOver("failed", no[2])
            _sbx_put(s, state="starting")   # from here a drill sees it as started
        if s.cut.is_set():
            _sbx_finish(s)
        elif not _sbx_begin(s):
            raise _SbxOver("failed", _SBX_SAY["recorder"])
    except _SbxOver as e:
        _sbx_cut(s, *e.args)
        _sbx_finish(s)
    except Exception as e:
        _sbx_log("queue", e)
        _sbx_cut(s, "failed", _SBX_SAY["error"])
        _sbx_finish(s)
    return None


# ---------------------------------------------------------------- the watch
def _sbx_must_end(s):
    """The reasons to end that do not come from a step: (state, sentence) or None."""
    now = _sbx_mono()
    if agent_paused() or agent_pausing():
        return "failed", _SBX_SAY["paused"]
    if (_sbx_wall() - s.t0w) - (now - s.t0m) > 30:
        return "failed", _SBX_SAY["slept"]
    if now - s.t0m >= _sbx_box.MAX_S:
        return "limit", ""
    if s.busy_at is not None and now - s.busy_at >= _sbx_box.IDLE_S:
        return "limit", ""
    if s.live and s.comp.ended:
        return _sbx_lost(s)
    if s.mid is not None and active_model() != s.mid:
        return "failed", _SBX_SAY["changed"]
    return None


def _sbx_lost(s):
    """A container ended by itself. What did the gate say before it went?"""
    with _SBX_LOCK:
        why = s.sites.ended
    if why == "time":
        return "limit", ""
    if why in ("data", "sites"):
        return "failed", _SBX_SAY[why]
    if why == "setup":
        return "failed", _SBX_SAY["guard"]
    return "failed", _SBX_SAY["part" if _sbx_box.engine_up(limit=1.0) else "engine"]


def _sbx_watch(s):
    while not s.over.wait(0.25) and not s.cut.is_set():
        try:
            why = _sbx_must_end(s)
        except Exception as e:
            _sbx_log("watch", e)
            why = "failed", _SBX_SAY["error"]
        if why:
            _sbx_cut(s, *why)


# ---------------------------------------------------------------- the worker
def _sbx_session(s):
    try:
        with model_hold("sandbox", user=True):
            _sbx_work(s)
    except _sbx_box.Stopped:
        pass                                # s.end says why
    except _SbxOver as e:
        _sbx_cut(s, *e.args)
    except _sbx_box.Trouble as e:
        word = str(e)
        _sbx_cut(s, *(_sbx_lost(s) if word == "part" and s.live and s.comp.ended
                      else ("failed", _SBX_SAY.get(word, _SBX_SAY["error"]))))
    except Exception as e:
        _sbx_log("session", e)
        _sbx_cut(s, "failed", _SBX_SAY["error"])
    finally:
        _sbx_finish(s)


def _sbx_aside(s, fn):
    """fn() on another thread, so that Stop never waits for it."""
    box, done = [], threading.Event()

    def run():
        try:
            box.append(fn())
        except Exception as e:
            _sbx_log("helper", e)
        finally:
            done.set()
    threading.Thread(target=run, name="sandbox-aside", daemon=True).start()
    while not done.wait(0.1):
        if s.cut.is_set():
            break
    if s.cut.is_set():
        raise _sbx_box.Stopped()
    return box[0] if box else None


def _sbx_sees(mid):
    """Can this model read a picture?"""
    fact = ((_sbx_g("_ADV_FACTS") or {}).get(mid) or {}).get("vision")
    if fact is True:
        return True
    try:
        if not any(m.get("id") == mid and m.get("backend") == "mlx_vlm" for m in _model_registry()):
            return False
        with open(os.path.join(_hf_snapshot_dir(mid), _model_subfolder_of(mid) or "", "config.json")) as f:
            return "vision_config" in json.load(f)
    except Exception:
        return False


def _sbx_work(s):
    b = _sbx_box
    if not b.engine_up():
        raise _SbxOver("failed", _SBX_SAY["engine_off"])
    s.setup = b.read_setup()
    if s.setup is None:
        raise _SbxOver("failed", "Not set up.")
    _sbx_write_last(s, "running")
    own, img = b.own_tag(b.DATA_DIR), s.setup["image"]
    try:
        rc, out, err, why = b.call(b.image_argv(img), 5, cap=1 << 18, stop=s.cut)
        if why == "time" or (rc and "o such image" not in err):
            raise b.Trouble("docker")
        if rc or why or not b.image_ok(out, img):
            _SBX["stale"] = (img, s.setup["built_at"])
            s.drop = True                   # the page then says that it needs a rebuild
            raise _SbxOver("failed", "Not set up.")
        while not _SBX_SWEEP.acquire(timeout=0.2):
            if s.cut.is_set():
                raise b.Stopped()
        try:
            left = b.sweep(own, stop=s.cut)
        finally:
            _SBX_SWEEP.release()
    except OSError:
        raise b.Trouble("docker") from None
    if left != 0:
        raise b.Trouble("docker" if left is None else "name")
    # the model first: no container waits for it
    if not (_sbx_aside(s, mlx_admission) or (False,))[0]:
        raise _SbxOver("failed", _SBX_SAY["memory"])
    if not _sbx_aside(s, model_online):
        if not _sbx_aside(s, lambda: agent_wake(wait=True, timeout=90)):
            raise _SbxOver("failed", _SBX_SAY["wake"])
    s.used, mid = True, active_model()
    s.sees = _sbx_sees(mid)
    s.text_only, s.mid = not s.sees, mid
    _sbx_put(s, stage="gate")

    def line(role, d):
        with _SBX_LOCK:
            if role == "gate":
                s.sites.feed(d, _sbx_wall())
            elif d.get("t") == "stage" and isinstance(d.get("p"), str) and d["p"] in _SBX_STAGE and s.end is None:
                s.stage = d["p"]
    s.comp = b.Computer(img, s.sid, own, stop=s.cut, on_line=line)
    s.comp.start(b.START_S)
    s.see, s.live = s.comp.see, True
    look = _sbx_look(s)
    s.busy_at = _sbx_mono()
    _sbx_loop(s, look)


def _sbx_ask_box(s, req, limit):
    """One call into the sandbox. None = no usable answer; three in a row end it."""
    t = _sbx_mono()
    try:
        r = s.comp.step(req, limit)
    finally:
        s.box_s += _sbx_mono() - t
    s.unusable = 0 if r is not None else s.unusable + 1
    if s.unusable >= 3:
        raise _sbx_box.Trouble("part")
    return r


def _sbx_keep(s, look):
    """The newest picture for the page, in memory only."""
    if look["png"]:
        with _SBX_LOCK:
            if _SBX["s"] is not s:
                return
            _SBX_SHOT_N[0] += 1
            s.shot = _SBX_SHOT_N[0]
            _SBX_SHOTS[s.shot] = (_sbx_mono(), look["png"])
            while len(_SBX_SHOTS) > _sbx_box.SHOTS_MAX:
                _SBX_SHOTS.popitem(last=False)


def _sbx_look(s):
    """Only look, until there is a screen."""
    limit = _sbx_box.EXEC_S["look"]
    for _ in range(3):
        r = _sbx_ask_box(s, {"v": 1, "op": "look", "t": limit - _sbx_box.CLIENT_EARLY_S, "pic": True}, limit)
        if r and r["look"]:
            _sbx_keep(s, r["look"])
            return r["look"]
        if s.cut.wait(1.0):
            raise _sbx_box.Stopped()
    raise _sbx_box.Trouble("part")


# ---------------------------------------------------------------- the model
def _sbx_answer(s, turn, png):
    """One answer of the local model, streamed. -> (HTTP code, text). The stream
    is closed as soon as there is one whole object, or no sign of one."""
    b = _sbx_box
    content = [{"type": "text", "text": turn}]
    if png:
        content.append({"type": "image_url", "image_url": {
            "url": "data:image/png;base64," + base64.b64encode(png).decode()}})
    body = {"model": s.mid, "temperature": 0, "max_tokens": 1800, "stream": True, "enable_thinking": False,
            "chat_template_kwargs": {"enable_thinking": False},
            "messages": [{"role": "system", "content": b.system_text(s.sees)},
                         {"role": "user", "content": content if png else turn}]}
    c, done = {"text": "", "code": 0, "late": False}, threading.Event()

    def enough(piece):
        c["text"] += piece
        if len(c["text"]) > 40000:
            return True
        if "}" in piece and b.first_object(b._THINK.sub("", c["text"])) is not None:
            return True
        return len(c["text"]) > 600 and "{" not in c["text"] and len(b._THINK.sub("", c["text"])) > 600

    def read():
        r = None
        try:
            r = local_urlopen(urllib.request.Request(
                _chat_url_of(MODEL_URL), data=json.dumps(body).encode(),
                headers={"Content-Type": "application/json"}), timeout=b.MODEL_S)
            with _SBX_LOCK:
                late = c["late"] or s.cut.is_set()
                s.wire = None if late else r
            if late:
                return
            if "event-stream" not in (r.headers.get("Content-Type") or ""):
                c["text"] = str(json.loads(r.read(1 << 20))["choices"][0]["message"]["content"] or "")
            else:
                while True:
                    ln = r.readline(1 << 20)
                    if not ln or ln.strip() == b"data: [DONE]":
                        break
                    if not ln.startswith(b"data:"):
                        continue
                    try:
                        piece = json.loads(ln[5:])["choices"][0]["delta"].get("content")
                    except (ValueError, KeyError, IndexError, TypeError, AttributeError):
                        continue
                    if isinstance(piece, str) and enough(piece):
                        break
            c["code"] = 200
        except urllib.error.HTTPError as e:
            c["code"] = e.code
            e.close()
        except Exception as e:
            c["code"] = 200 if c["text"] else 0
            if not c["late"] and not s.cut.is_set():
                _sbx_log("model", e)
        finally:
            with _SBX_LOCK:
                if s.wire is r:
                    s.wire = None
            if r is not None:
                with _sbx_ctx.suppress(Exception):
                    r.close()
            done.set()
    t = _sbx_mono()
    s.calls += 1
    threading.Thread(target=read, name="sandbox-model", daemon=True).start()
    while not done.wait(0.1):
        if s.cut.is_set() or _sbx_mono() - t >= b.MODEL_S:
            with _SBX_LOCK:
                c["late"], wire = True, s.wire
            _sbx_hangup(wire)
            break
    s.model_s += _sbx_mono() - t
    if s.cut.is_set():
        raise b.Stopped()
    return (0, "") if c["late"] else (c["code"], c["text"])


# ---------------------------------------------------------------- the loop
def _sbx_turn(s):
    """Before every model call: is there a reason to end? A chat reply goes first."""
    while True:
        why = _sbx_must_end(s)
        if why:
            raise _SbxOver(*why)
        if s.cut.is_set():
            raise _sbx_box.Stopped()
        if chat_jobs_active():
            _sbx_put(s, state="waiting")
            s.cut.wait(0.3)
            continue
        if not (_sbx_aside(s, mlx_admission) or (False,))[0]:
            raise _SbxOver("failed", _SBX_SAY["memory"])
        _sbx_put(s, state="running")
        return


def _sbx_note(s, note):
    if note:
        with _SBX_LOCK:
            if note in s.notes:
                s.notes.remove(note)
            s.notes = (s.notes + [note])[-_sbx_box.NOTES_MAX:]


def _sbx_site(s, look):
    """The number of the site in front, never its name (for the recorder)."""
    try:
        host = (urllib.parse.urlsplit(look["url"]).hostname or "").lower()
    except ValueError:
        return ""
    with _SBX_LOCK:
        names = list(s.sites.ok)
    return ", site %d" % (names.index(host) + 1) if host in names else ""


def _sbx_after_open(s, url, ok, err, since):
    """The gate knows better than Chromium why a page did not open."""
    if ok and not url.startswith("http:"):
        return ok, err
    end = time.monotonic() + 0.3
    while True:
        with _SBX_LOCK:
            v = s.sites.verdict(url, ok, since)
        if v == "blocked":
            return False, "blocked"
        if time.monotonic() >= end or s.cut.wait(0.05):
            break
    if v == "unreachable" and err not in ("slow", "blank", "not_ready", "unclear"):
        return False, "unreachable"
    return ok, err


def _sbx_done_step(s, a, words, ok, why, line, site):
    with _SBX_LOCK:
        s.last = words
        s.steps.append({"i": s.step, "k": a["action"], "words": words, "ok": ok, "why": why})
        s.history = (s.history + ["%d. %s" % (s.step, line)])[-_sbx_box.HISTORY_MAX:]
        s.busy_at = _sbx_mono()
    _sbx_record(s, str(s.step), a["action"], "Step %d%s%s" % (s.step, site, "" if ok else " · did not work"))


def _sbx_loop(s, look):
    b = _sbx_box
    trail, wrong, bad, same, out, t0 = [], "", 0, 0, None, _sbx_mono()
    while True:
        _sbx_turn(s)
        left, step = s.left_s(), s.step + 1
        avg = (_sbx_mono() - t0) / s.step if s.step else 0.0
        last = (step >= b.MAX_STEPS or left < max(b.LAST_LEFT_S, 1.5 * avg) or s.calls + 1 >= b.MODEL_CALLS)
        hints, key = [], b.screen_key(look)
        if b.loop_state(trail) == "hint" and (key == trail[-1][1] or len(set(trail[-8:])) <= 3 <= len(trail) - 5):
            hints.append(b.repeat_line(trail))
        if last:
            hints.append(b.LAST_TURN)
        elif step >= b.HINT_STEP or left < max(180, 4 * avg):
            hints.append(b.NEAR_END)
        code, text = _sbx_answer(s, b.turn_text(s.goal, s.notes, s.history, step, max(0, left), look,
                                                "\n".join(hints), wrong, s.sees, out),
                                 look["png"] if s.sees else None)
        if code == 400 and s.sees and look["png"]:
            s.sees, s.text_only = False, True       # it cannot read pictures: the list alone
            continue
        if code != 200:
            raise _SbxOver(*(_sbx_must_end(s) or ("failed", _SBX_SAY["gone"])))

        # ---- what does it want?
        a = None
        try:
            a = b.parse_action(text, b._items(look), can_see=s.sees, last=last)
            _sbx_note(s, a.pop("note", ""))
            pair = (b.act_key(a), key)
            if b.is_repeat(trail, pair):
                same += 1
                raise b.Bad(b.repeat_line(trail))
            if a["action"] == "done" and not s.did and not s.early and not last:
                s.early = True
                raise b.Bad(_SBX_NOTHING_DONE)
        except b.Bad as e:
            bad, wrong = bad + 1, str(e)
            if last:
                words = b.salvage_done(text)
                if words or bad >= b.WRONG_MAX or s.calls >= b.MODEL_CALLS:
                    s.result, s.result_open = words, bool(words)
                    raise _SbxOver("limit", "") from None
            elif bad >= b.WRONG_MAX:
                raise (_SbxOver("stuck", "") if same >= bad else
                       _SbxOver("failed", _SBX_SAY["answers"])) from None
            continue
        bad, same, wrong, out = 0, 0, "", None
        s.step = step
        if a["action"] == "done":
            _sbx_done_step(s, a, b.step_words(a, look), True, "", "done", "")
            s.result, s.result_open = a["result"], not s.did
            raise _SbxOver("finished", "")

        # ---- do it
        said, since = b.say_action(a, look), _sbx_wall()
        if a["action"] == "look":
            new = _sbx_look(s)
            ok, err = True, None
        else:
            limit = b.EXEC_S[a["action"]]
            r = _sbx_ask_box(s, {"v": 1, "op": "act", "t": limit - b.CLIENT_EARLY_S, "pic": True, "a": a}, limit)
            ok, err = (r["ok"], r["err"]) if r else (False, "failed")
            if a["action"] == "open_url":
                ok, err = _sbx_after_open(s, a["url"], ok, err, since)
            if a["action"] == "run" and r and r["out"] is not None:
                out = (r["out"], r["code"], r["cut"])
            new = r["look"] if r else None
            if new:
                _sbx_keep(s, new)
            else:
                new = _sbx_look(s)
        s.did = s.did or (ok and a["action"] not in ("look", "wait"))
        err = err if err in b.ERR_SAY else "failed"
        if not ok:
            says = b.ERR_SAY[err]           # for the model: what to do now
        elif a["action"] == "run":
            says = "ok" if out is None or out[1] is None else "ended with exit code %d" % out[1]
        elif a["action"] in ("click", "type", "key"):
            says = "ok, " + ("a new tab opened" if new["follow"] else
                             "the page changed" if b.screen_key(new) != key else "the page looks the same")
        else:
            says = "ok"
        _sbx_done_step(s, a, b.step_words(a, look, ok), ok, "" if ok else b.ERR_OWNER[err],
                       "%s: %s" % (said, says), _sbx_site(s, new))
        trail = (trail + [pair])[-16:]
        if b.loop_state(trail) == "stuck":
            raise _SbxOver("stuck", "")
        look = new


# ---------------------------------------------------------------- the end
def _sbx_write_last(s, state):
    """For display after a restart. Nothing reads it as a permission or a count."""
    try:
        os.makedirs(_sbx_box.SBX_DIR, mode=0o700, exist_ok=True)
        write_json(os.path.join(_sbx_box.SBX_DIR, "last.json"), {
            "v": 1, "state": state, "steps": s.step, "seconds": s.seconds(), "at": int(_sbx_wall()), "from": s.source})
    except Exception as e:
        _sbx_log("last.json", e)


def _sbx_summary(s, state):
    n = s.sites
    return "%s · %d step%s · %d s · model %d s, sandbox %d s · %d site%s, %d refused · %.1f MB up, %.1f MB down" % (
        state, s.step, "" if s.step == 1 else "s", s.seconds(), s.model_s, s.box_s, len(n.ok),
        "" if len(n.ok) == 1 else "s", max(n.refused, len(n.no)), n.up / 1e6, n.down / 1e6)


def _sbx_finish(s):
    """The one way out. Both containers go first, then everybody is told."""
    b = _sbx_box
    _sbx_cut(s, "failed", _SBX_SAY["error"])        # counts only when nobody gave a reason
    state, why = s.end
    gone = True
    try:
        if s.comp is not None:
            gone = s.comp.end()
            if not gone:
                time.sleep(2)
                gone = b.sweep(s.comp.own, s.sid) == 0
    except Exception as e:
        _sbx_log("end", e)
        gone = False
    s.over.set()
    s.step = len(s.steps)                           # one that was cut short does not count
    if s.begun:
        s.t_end = _sbx_mono()
        _sbx_write_last(s, state)
        _sbx_record(s, "end", "Sandbox computer", _sbx_summary(s, state))
    with _SBX_LOCK:
        s.t_end = _sbx_mono()
        s.state, s.line, s.left = state, why, not gone
        _SBX["out"] = max(_SBX["out"], s.sites.last_out)
        if s.begun:
            _SBX["ended"] = s.t_end
        if s.drop and _SBX["s"] is s:
            _SBX["s"] = None
    t = threading.Timer(b.SHOT_AGE_S + 5, _sbx_prune)
    t.daemon = True
    t.start()
    kick = _sbx_g("_prewarm_kick")
    if s.used and callable(kick) and not agent_paused() and model_online():
        kick("sandbox")                             # the chat's long prompt left the model's cache
    end = time.monotonic() + b.GONE_S
    while s.left:                                   # only docker's own word ends this, never the time
        s.left_long = time.monotonic() >= end       # nothing ends by itself any more: the page says what to do
        time.sleep(_SBX_LATER_S if s.left_long else _SBX_AGAIN_S)
        with _sbx_ctx.suppress(Exception):
            if b.sweep(s.comp.own, s.sid) == 0:
                s.left = s.left_long = False


def _sbx_prune():
    """Drop what is too old: pictures, an ended session, a goal nobody started."""
    b, now = _sbx_box, _sbx_mono()
    with _SBX_LOCK:
        for n in [n for n, (at, _) in _SBX_SHOTS.items() if now - at >= b.SHOT_AGE_S]:
            del _SBX_SHOTS[n]
        s, a = _SBX["s"], _SBX["ask"]
        if a and now - a["at"] >= b.ASK_S:
            _SBX["ask"] = None
        if s and s.state not in _SBX_RUNNING and s.t_end is not None and now - s.t_end >= b.SHOT_AGE_S:
            _SBX["s"] = None


# ---------------------------------------------------------------- what the page shows
def _sbx_state():
    """-> (state, session or None)."""
    with _SBX_LOCK:
        s = _SBX["s"]
        if s:
            return s.state, s
    if not _sbx_setup():
        return ("off" if _sbx_box.read_setup() is None else "stale"), None
    return ("ready" if _sbx_engine() else "noengine"), None


def _sbx_status():
    """Counts, and `asked`: when the waiting request came in, 0 without one. Not one word of a goal."""
    state, s = _sbx_state()
    a = _SBX["ask"]
    return {"ok": True, "setup": _sbx_box.read_setup() is not None, "state": state, "run": _SBX["run"],
            "step": s.step if s else 0, "steps_max": _sbx_box.MAX_STEPS, "seconds": s.seconds() if s else 0,
            "from": s.source if s else "", "result_open": bool(s and s.result_open), "asked": a["wall"] if a else 0}, s


def _sbx_setup_cmd():
    p = os.path.join(os.path.dirname(_sbx_box.HERE), "tools", "sandbox.sh")
    if p.startswith(_sbx_box.HOME + "/"):
        p = "~" + p[len(_sbx_box.HOME):]
    return re.sub(r"([^\w@%+=:,./~-])", r"\\\1", p) + " setup"


def _sbx_line(state, s):
    """(line, command) of the card."""
    what = "A throwaway computer with a web browser, separate from this Mac. "
    if state == "off":
        return what + "Not set up. In Terminal, this shows the downloads (about 406 MB) and asks first:", _sbx_setup_cmd()
    if state == "stale":
        return what + "It needs a rebuild. In Terminal, run:", _sbx_setup_cmd()
    if state == "noengine":
        return what + "OrbStack is not running. To start it, run:", "open -a OrbStack"
    if state == "ready":
        return "A throwaway computer with a web browser. It has none of your files. Never sign in there.", ""
    steps = "%d step%s" % (s.step, "" if s.step == 1 else "s")
    if state == "running":
        m = int(max(0, s.left_s()) // 60)
        return "Step %d of %d · %s left" % (max(1, s.step), _sbx_box.MAX_STEPS,
                                            "%d min" % m if m else "less than a minute"), ""
    if state == "finished" and s.result_open:       # its result says "Not finished"
        state = "stopped"
    return {"queued": "Starts when the chat reply ends", "starting": _SBX_STAGE[s.stage],
            "waiting": "Waits for the chat", "stopping": "Stopping",
            "finished": "Finished · %s · %d min" % (steps, max(1, round(s.seconds() / 60))),
            "stopped": "Stopped after " + steps, "limit": "It reached its limit", "stuck": "It went in circles",
            }.get(state) or s.line, ""


def _sbx_view(ctx):
    v, s = _sbx_status()
    state = v["state"]
    with _SBX_LOCK:
        a = _SBX["ask"]
        v["line"], v["cmd"] = _sbx_line(state, s)
        live = state in _SBX_RUNNING
        v.update(can_start=state == "ready", can_stop=live and state != "stopping",
                 can_use=bool(s and state in _SBX_USABLE and (s.result or s.notes)), can_clear=bool(s and not live),
                 ask={"id": a["id"], "goal": a["goal"]} if a else None,
                 from_line=_SBX_FROM.get(s.source, "") if s else "")
        for k, empty in (("goal", ""), ("last", ""), ("shot", None), ("result", ""),
                         ("text_only", False), ("left", False), ("left_long", False)):
            v[k] = getattr(s, k) if s else empty
        v["see"] = s.see if s else True
        v["notes"], v["steps"] = (list(s.notes), list(s.steps)) if s else ([], [])
        v["sites"] = list(s.sites.ok) if s else []
        no = [{"h": h, "why": _SBX_REASON.get(w, "refused")} for h, (w, _) in s.sites.no.items()] if s else []
        v["refused"], v["refused_n"] = no, max(s.sites.refused, len(no)) if s else 0
        if v["shot"] not in _SBX_SHOTS:
            v["shot"] = None
    return v


# ---------------------------------------------------------------- routes
def _sbx_owner_ok(ctx):
    """The dashboard window, as far as headers can tell. A speed bump: a program
    on this Mac can send the same ones (CLAUDE.md, the owner check)."""
    fn = _sbx_g("_ghc_from_dashboard")
    try:
        return getattr(ctx, "nonce_ok", None) is not False and callable(fn) and fn(ctx) is True
    except Exception:
        return False


def _sbx_no(error, code, message):
    return {"ok": False, "error": error, "message": message}, code


def _sbx_shot(ctx):
    n = ctx.body.get("n")
    if isinstance(n, bool) or not isinstance(n, int):
        return _sbx_no("bad_type", 400, "The number must be a whole number.")
    with _SBX_LOCK:
        got = _SBX_SHOTS.get(n)
    if not got:
        return {"ok": False, "error": "gone"}, 404
    return {"ok": True, "n": n, "uri": "data:image/png;base64," + base64.b64encode(got[1]).decode()}


def _sbx_use(ctx):
    with _SBX_LOCK:
        s = _SBX["s"]
        if not s or s.state not in _SBX_USABLE or not (s.result or s.notes):
            return _sbx_no("nothing", 409, "There is no result.")
        got = s.result, tuple(s.notes), s.state == "finished" and not s.result_open
    return {"ok": True, "text": _sbx_box.chat_text(*got)}


def _sbx_start(ctx):
    ask, goal = ctx.body.get("ask"), ctx.body.get("goal")
    if ask is not None and not isinstance(ask, str):
        return _sbx_no("bad_type", 400, "The request's id must be text.")
    if ask is not None:
        s, no = _sbx_claim("request", None, "starting", ask=ask)    # a goal beside it does not count
    else:
        s, no = _sbx_claim("page", goal, "starting")
    if no:
        return _sbx_no(*no)
    if not _sbx_begin(s):
        with _SBX_LOCK:
            if _SBX["s"] is s:
                _SBX["s"] = None
        return _sbx_no("no_recorder", 503, _SBX_SAY["recorder"])
    return {"ok": True, "run": s.n, "state": "starting"}


def _sbx_stop(ctx):
    s = _SBX["s"]
    if s is not None and s.state in _SBX_RUNNING:
        _sbx_cut(s, "stopped")
        return {"ok": True, "state": "stopping"}
    return {"ok": True, "state": _sbx_state()[0]}


def _sbx_ask(ctx):
    """Anybody may ask. It starts nothing: one goal waits for the owner's click."""
    goal = ctx.body.get("goal")
    if not isinstance(goal, str):
        return _sbx_no("bad_type", 400, "The goal must be text.")
    if not _sbx_setup():
        return _sbx_no("off", 409, "Not set up.")
    text, why = _sbx_goal("request", goal)
    if text is None:
        return _sbx_no("bad_goal", 400, why)
    if _sbx_secret(text):
        return _sbx_no("secret", 400, "The goal looks like it holds a password or key.")
    if _sbx_never(text):
        return _sbx_no("never", 403, "Your Trust settings do not allow it.")
    with _SBX_LOCK:
        if _SBX["ask"]:
            return _sbx_no("one_waiting", 409, "Another request is already waiting.")
        if _SBX["dismissed"] is not None and _sbx_mono() - _SBX["dismissed"] < _sbx_box.ASK_GAP_S:
            return _sbx_no("not_now", 409, "It cannot be asked for now.")
        _SBX["ask"] = {"id": secrets.token_hex(16), "goal": text, "at": _sbx_mono(), "wall": int(_sbx_wall())}
    return {"ok": True}


def _sbx_dismiss(ctx):
    ask, session = ctx.body.get("ask"), ctx.body.get("session")
    if any(x is not None and x is not True for x in (ask, session)) or not (ask or session):
        return _sbx_no("bad_type", 400, 'Send "ask": true or "session": true.')
    if session and not _sbx_owner_ok(ctx):
        return dict(_SBX_OWNER_ONLY), 403       # clearing a session removes what it did from the page
    with _SBX_LOCK:
        if session and _sbx_running():
            return _sbx_no("busy", 409, "A session is already running.")
        if ask and _SBX["ask"]:
            _SBX["ask"], _SBX["dismissed"] = None, _sbx_mono()
        if session:
            _SBX["s"] = None
            _SBX_SHOTS.clear()
    return {"ok": True}


def _sbx_route(fn, owner):
    def handler(ctx):
        try:
            if owner and not _sbx_owner_ok(ctx):
                return dict(_SBX_OWNER_ONLY), 403
            _sbx_prune()
            return fn(ctx)
        except Exception as e:
            _sbx_log("route", e)
            return _sbx_no("internal", 500, _SBX_SAY["error"])
    return handler


register_get("/api/sandbox/state", _sbx_route(lambda ctx: _sbx_status()[0], False))
_sbx_gates = globals().setdefault("ROUTE_OWNER_GATES", {})
for _sbx_p, _sbx_f, _sbx_o in (("view", _sbx_view, True), ("shot", _sbx_shot, True), ("use", _sbx_use, True),
                               ("start", _sbx_start, True), ("stop", _sbx_stop, False), ("ask", _sbx_ask, False),
                               ("dismiss", _sbx_dismiss, False)):
    register_post("/api/sandbox/" + _sbx_p, _sbx_route(_sbx_f, _sbx_o))
    if _sbx_o:
        _sbx_gates["/api/sandbox/" + _sbx_p] = lambda method, path, body: True
_sbx_gates["/api/sandbox/dismiss"] = lambda method, path, body: not (
    isinstance(body, dict) and body.get("session") is None)


# ---------------------------------------------------------------- at load
def _sbx_after_restart():
    """last.json said "running": this process never saw that session, and its
    containers ended with the old process. One line on the page, nothing else."""
    try:
        with open(os.path.join(_sbx_box.SBX_DIR, "last.json"), encoding="utf-8") as f:
            d = json.loads(f.read(4096))
        if not isinstance(d, dict) or d.get("v") != 1 or d.get("state") != "running":
            return
        s = _SbxSession("", d.get("from") if d.get("from") in ("page", "chat", "request") else "page", "failed")
        s.line, s.t_end = _SBX_SAY["restart"], s.t0m
        _SBX["s"] = s
        _sbx_write_last(s, "failed")
    except Exception:
        pass                                    # not there, or not ours to read


def _sbx_boot(wait=10):
    """Once after the start: remove what an earlier dashboard left behind."""
    time.sleep(wait)
    try:
        d = _sbx_setup()
        if not d or not _sbx_box.engine_up():
            return
        with _SBX_SWEEP:                        # a session that starts now waits for this
            if _sbx_running():
                return
            _sbx_box.sweep(_sbx_box.own_tag(_sbx_box.DATA_DIR))
            rc, out, err, why = _sbx_box.call(_sbx_box.image_argv(d["image"]), 5, cap=1 << 18)
        if not why and ("o such image" in err if rc else not _sbx_box.image_ok(out, d["image"])):
            _SBX["stale"] = (d["image"], d["built_at"])
    except Exception as e:
        _sbx_log("sweep", e)


_sbx_after_restart()
if __name__ == "__main__":                      # the dashboard itself, not somebody's import of server.py
    threading.Thread(target=_sbx_boot, name="sandbox-sweep", daemon=True).start()
try:
    import hermes_rpc as _sbx_rpc
    if hasattr(_sbx_rpc, "SANDBOX_HOOK"):
        _sbx_rpc.SANDBOX_HOOK = _sbx_card_approved
except Exception as _sbx_e:
    _sbx_log("hook", _sbx_e)
