# ==========================================================================
# aux_bglane.py — Start and Stop for the background lane (Settings › Models)
#
# The lane is a second model server (com.hermes.mlx-bg, mlx-server-bg.sh, port
# 8081) for briefings, news and other background jobs. Until 2026-12-23 it
# could only be started from a terminal. This module is the owner's switch for
# it, and nothing else in the dashboard calls it:
#   * it never runs at login, on a schedule or as part of a wake or an update.
#     Only POST /api/bg-lane {"action": "start"} mints the start token that
#     mlx-server-bg.sh asks for
#   * Pause parks only the assistant. The lane has its own Stop, and it keeps
#     its memory until that is used, the Mac restarts, or it crashes
#   * Start is refused when the model is not on this Mac, when it does not fit
#     beside the assistant, or when what runs now leaves no room for it. Which
#     model the lane loads (bg-model) is chosen through POST
#     /api/onboarding/apply {"background": id}, as before.
#
# exec'd into server.py's globals (aux files run in name order), so every name
# from another module is looked up when it is needed.
# ==========================================================================

import threading as _bgl_threading

BGL_LABEL = "com.hermes.mlx-bg"
BGL_PLIST = os.path.join(HOME, "Library", "LaunchAgents", BGL_LABEL + ".plist")
BGL_TOKEN = os.path.join(DATA, "model-start-ok-bg")
BGL_STOPPED = os.path.join(DATA, "bg-lane-stopped")
BGL_LOG = "~/.hermes/logs/mlx-bg.log"
BGL_SPAWN_S = 20          # launchd holds a job back up to 15 s (ThrottleInterval)
BGL_STOP_WAIT_S = 20.0    # a server with an answer in flight takes a while to go

_bgl_lock = _bgl_threading.Lock()      # one start or stop at a time
_bgl_asked = {"at": 0.0}               # this process's last Start that began
_bgl_short = {"gb": 0.0}               # what a Start refused for want of room needs


def _bgl_g(name, default=None):
    return globals().get(name, default)


def _bgl_probe():
    """Does the lane answer right now (not bg_online()'s 15 s cache)?"""
    up = bool(_bgl_g("_bg_probe", lambda: False)())
    wc = _bgl_g("_widget_cache")
    hit = wc.get("bg_online") if isinstance(wc, dict) else None
    if hit and bool(hit[1]) != up:
        wc.pop("bg_online", None)      # work goes to it, or leaves it, at once
    return up


def _bgl_state(up):
    """running | starting | failed | off. "failed" is a Start of ours whose
    process went away before anything here saw it answer."""
    if up:
        _bgl_asked["at"] = 0.0
        return "running"
    at = _bgl_asked["at"]
    if at and _bgl_g("_onb_bg_proc_alive", lambda: False)():
        return "starting"
    if at:
        return "starting" if time.time() - at < BGL_SPAWN_S else "failed"
    return "off"


def _bgl_payload():
    """What /api/models adds to its `bg` block. No port probe of its own."""
    st = _bgl_state(bool(bg_online()))
    out = {"state": st, "next": _bgl_g("_onb_bg_pending", lambda: "")() or None}
    if st == "failed":
        out["error"] = "It stopped by itself. %s says why." % BGL_LOG
    if _bgl_short["gb"] and st in ("off", "failed") and not _bgl_room(_bgl_short["gb"])[0]:
        out["no_room"] = True          # the model menu then offers Free memory now
    return out


def _bgl_room(need):
    """(is there room for `need` GB more now, GB held, the ceiling)."""
    ok, gb, soft = mlx_admission()
    return bool(ok and not (gb and gb + need >= soft)), gb, soft


def _bgl_get(ctx=None):
    up = _bgl_probe()
    out = {"ok": True, "model": bg_model(), "online": up}
    out.update(_bgl_payload())
    return out


def _bgl_refusal(mid):
    """Why the lane cannot start with `mid` now, in words, or ""."""
    if not _bgl_g("_onb_model_complete", lambda _m: False)(mid):
        return "%s is not on this Mac yet. Download it first." % _bgl_label(mid)
    pair, fn = None, _bgl_g("_adv_lane_pair")
    try:
        pair = fn(mid) if callable(fn) else None
    except Exception as e:
        print("[bg-lane] no memory estimate: %s" % type(e).__name__, file=sys.stderr, flush=True)
    pair = pair or {}
    if pair.get("verdict") == "no":
        return pair["text"]
    # what runs now, not the estimate: a full cache can hold much more
    need = pair.get("lane_gb") or 0
    room, gb, soft = _bgl_room(need)
    _bgl_short["gb"] = 0.0 if room else need or 0.1
    if not room:
        # the page's own figure, a little under the ceiling this is held to
        return ("The assistant holds %d GB now, and %s needs about %d more. Models may use %d GB here. "
                "Press Free memory now in the model menu (the assistant restarts), then Start again."
                % (round(gb or 0), _bgl_label(mid), round(need), round(min(pair.get("limit_gb") or soft, soft))))
    return ""


def _bgl_label(mid):
    try:
        return (_model_entry(mid) or {}).get("label") or mid.split("/")[-1]
    except Exception:
        return mid.split("/")[-1]


def _bgl_ctl(*args):
    return subprocess.run(["launchctl"] + list(args), capture_output=True,
                          text=True, timeout=20)


def _bgl_launch():
    """Token, bootstrap, kickstart: server.py's _mlx_start for this lane. ""
    or why not."""
    dom = "gui/%d" % os.getuid()
    if not os.path.exists(BGL_PLIST):
        return "its service is not installed. Run ./install-services.sh"
    try:
        with open(BGL_TOKEN, "w") as f:
            f.write(str(time.time()))
    except OSError as e:
        return "could not write the start token: %s" % type(e).__name__

    def loaded():
        return _bgl_ctl("print", dom + "/" + BGL_LABEL).returncode == 0
    try:
        if not loaded():
            r = _bgl_ctl("bootstrap", dom, BGL_PLIST)
            if r.returncode != 0 and not loaded():
                time.sleep(3)          # launchd needs a beat after a bootout
                r = _bgl_ctl("bootstrap", dom, BGL_PLIST)
                if r.returncode != 0 and not loaded():
                    return _bgl_unmint("launchctl bootstrap", r)
        r = _bgl_ctl("kickstart", dom + "/" + BGL_LABEL)
        return "" if r.returncode == 0 else _bgl_unmint("launchctl kickstart", r)
    except (OSError, subprocess.SubprocessError) as e:
        return _bgl_unmint("launchctl", None, type(e).__name__)


def _bgl_unmint(what, r, why=""):
    """A Start that did not begin leaves no token for a later one to use."""
    _bgl_rm(BGL_TOKEN)
    why = why or "exit %d %s" % (r.returncode, " ".join((r.stderr or "").split())[:200])
    print("[bg-lane] %s failed: %s" % (what, why), file=sys.stderr, flush=True)
    return "macOS would not start it (the dashboard log says more)"


def _bgl_rm(path):
    try:
        os.remove(path)
    except OSError:
        pass


def _bgl_forget():
    wc = _bgl_g("_widget_cache")
    if isinstance(wc, dict):
        for k in ("bg_online", "mlx_ram", "mlx_ram_fast", "adv_advice"):
            wc.pop(k, None)


def _bgl_start():
    served = _bgl_g("_onb_bg_served", lambda: (False, None))()
    if served[0]:
        return dict(_bgl_get(), already=True)
    promote = _bgl_g("_onb_bg_promote")
    if callable(promote):
        promote()                      # a model chosen while the last one ran
    mid = bg_model()
    why = _bgl_refusal(mid)
    if why:
        return {"ok": False, "error": why}, 409
    why = _bgl_launch()
    if why:
        return {"ok": False, "error": "It did not start: " + why + "."}, 500
    _bgl_rm(BGL_STOPPED)
    _bgl_asked["at"] = time.time()
    _bgl_forget()
    return dict(_bgl_get(), started=True)


def _bgl_stop():
    _bgl_rm(BGL_TOKEN)
    alive = _bgl_g("_onb_bg_proc_alive", lambda: False)
    try:
        r = _bgl_ctl("bootout", "gui/%d/%s" % (os.getuid(), BGL_LABEL))
        note = "exit %d" % r.returncode
    except (OSError, subprocess.SubprocessError) as e:
        note = type(e).__name__
    end = time.time() + BGL_STOP_WAIT_S
    while _bgl_probe() or alive():
        if time.time() >= end:
            print("[bg-lane] still up after bootout (%s)" % note, file=sys.stderr, flush=True)
            return {"ok": False, "error": "It is still running. If you started it in a terminal, "
                                          "stop it there."}, 500
        time.sleep(0.4)
    _bgl_asked["at"] = 0.0
    try:
        with open(BGL_STOPPED, "w") as f:      # the advisor stops counting its memory
            f.write(str(time.time()))
    except OSError:
        pass
    promote = _bgl_g("_onb_bg_promote")
    if callable(promote):
        promote()
    _bgl_forget()
    return dict(_bgl_get(), stopped=True)


def _bgl_post(ctx):
    act = (ctx.body if isinstance(ctx.body, dict) else {}).get("action")
    if act not in ("start", "stop"):
        return {"ok": False, "error": 'action must be "start" or "stop"'}, 400
    if not _bgl_lock.acquire(blocking=False):
        return {"ok": False, "error": "It is already starting or stopping."}, 409
    try:
        return _bgl_start() if act == "start" else _bgl_stop()
    finally:
        _bgl_lock.release()


register_get("/api/bg-lane", _bgl_get)
register_post("/api/bg-lane", _bgl_post)
