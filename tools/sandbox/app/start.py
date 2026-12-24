#!/usr/bin/python3 -I
"""start.py: the first program of the sandbox computer.

Starts, in this order: folders, screen, message bus, window manager,
accessibility, relay, Chromium, certificate and tokens, NVIDIA's three
controllers, one browser session, one tab in front. Then it says `ready` and
only watches. The window manager comes before the controllers: the computer
controller looks for it once, and without it every picture fails for good.

Its input is the life line. End of input, HARD_S seconds, or a part that ends:
this program ends, and the container with it. A Chromium that ends later is only
reported, because NVIDIA's browser service starts it again through chromium.sh.

One JSON object per line on stdout. Nothing in here asks for its own full host
name: without a network that takes ten seconds."""
import json
import os
import secrets
import signal
import socket
import subprocess
import sys
import threading
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import client as C                                               # noqa: E402

HARD_S = 1320
START_S = 85                           # the Mac gives up after 90
SEE_S = 12                             # so long may accessibility be later than the rest
APP, NOCA, PATH = "/opt/hermes", "/opt/noca", "/usr/local/bin:/usr/bin:/bin"
RUN, TMP, HOME = C.RUN, "/tmp", C.HOME
DISPLAY, BUS = ":99", "unix:path=/run/sbx/bus"
RELAY = 3128
CONTROLLERS = ("computer", "browser", "terminal")
T0 = time.monotonic()

parts = {}                             # name -> [(Popen, log file)]
helpers = set()                        # the short ones, while they run
say_lock = threading.Lock()
launch_lock = threading.Lock()         # a part is begun AND noted, or not begun


class Dead(Exception):
    """This part did not start, or it ended."""


def say(**line):
    b = json.dumps(line, separators=(",", ":")).encode() + b"\n"
    try:
        with say_lock:
            os.write(1, b)
    except OSError:
        end()                          # nobody reads any more


def end(code=0):
    """Everything we started goes, then this program. The container follows.
    The lock is never given back: from here on nothing new begins."""
    launch_lock.acquire(timeout=2)
    for p in [p for group in list(parts.values()) for p, _ in group] + list(helpers):
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except OSError:
            pass
    os._exit(code)


def life_line():
    """A thread of its own: it also ends a start that waits for something."""
    try:
        while os.read(0, 4096):
            pass
    except OSError:
        pass
    say(t="end", why="input")
    end()


# ------------------------------------------------------- small helpers
def environment(**more):
    """Built from nothing. No proxy variable: the controllers would use it for
    their calls to Chromium's debug port."""
    env = {"PATH": PATH, "HOME": HOME, "LANG": "C.UTF-8", "DISPLAY": DISPLAY,
           "DBUS_SESSION_BUS_ADDRESS": BUS, "XDG_SESSION_TYPE": "x11", "XDG_RUNTIME_DIR": RUN + "/xdg",
           "XDG_CONFIG_HOME": HOME + "/.config", "XDG_CACHE_HOME": HOME + "/.cache", "TMPDIR": TMP,
           "ACCESSIBILITY_ENABLED": "1", "GSETTINGS_BACKEND": "memory"}
    env.update(more)
    return env


def launch(part, argv, env=None, cwd="/", log=None):
    path = "%s/log/%s" % (TMP, log or part)
    with open(path, "ab") as f:
        with launch_lock:
            try:
                p = subprocess.Popen(argv, env=env or environment(), cwd=cwd, stdin=subprocess.DEVNULL,
                                     stdout=f, stderr=f, start_new_session=True)
            except OSError:
                raise Dead(part) from None
            parts.setdefault(part, []).append((p, path))


def quiet(argv, limit=5.0):
    """-> what a short helper printed, or None when it failed."""
    with launch_lock:
        try:
            p = subprocess.Popen(argv, env=environment(), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                 stderr=subprocess.DEVNULL, start_new_session=True)
        except OSError:
            return None
        helpers.add(p)
    try:
        out = p.communicate(timeout=limit)[0]
    except subprocess.TimeoutExpired:
        p.kill()
        p.communicate()
        return None
    finally:
        helpers.discard(p)
    return out.decode("utf-8", "replace") if p.returncode == 0 else None


def check():
    """Raise when a part ended."""
    for name, group in parts.items():
        if any(p.poll() is not None for p, _ in group):
            raise Dead(name)


def wait_for(part, test, limit=30.0, pause=0.1):
    stop = min(time.monotonic() + limit, T0 + START_S)
    while True:
        check()
        if test():
            return
        if time.monotonic() >= stop:
            raise Dead(part)
        time.sleep(pause)


def port_open(port):
    try:
        socket.create_connection((C.HOST, port), timeout=1.0).close()
        return True
    except OSError:
        return False


def write(name, text):
    fd = os.open(RUN + "/" + name, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(text)


# ------------------------------------------------------- the parts, in order
def folders():
    os.umask(0o077)
    os.makedirs(TMP + "/.X11-unix", exist_ok=True)
    os.chmod(TMP + "/.X11-unix", 0o1777)
    for name in CONTROLLERS:
        for sub in ("tmp", "work"):
            os.makedirs("%s/%s/%s" % (TMP, name, sub), exist_ok=True)
    for d in (TMP + "/log", RUN + "/xdg", HOME + "/.config", HOME + "/.cache", HOME + "/Downloads"):
        os.makedirs(d, mode=0o700, exist_ok=True)


def screen():
    # -noreset: else the server may start over when its last program ends, which
    # is what xprop below does, just when the window manager wants to connect
    launch("screen", ["Xvfb", DISPLAY, "-screen", "0", "%dx%dx24" % (C.W, C.H), "-nolisten", "tcp", "-noreset"])
    wait_for("screen", lambda: quiet(["xprop", "-root"]) is not None)


def bus():
    launch("bus", ["dbus-daemon", "--session", "--nofork", "--address=" + BUS])
    path = BUS.split("path=", 1)[1]
    wait_for("bus", lambda: os.path.exists(path), 15)


def window_manager():
    launch("window", ["matchbox-window-manager", "-use_titlebar", "no"])
    wait_for("window", lambda: "window id" in (quiet(["xprop", "-root", "_NET_SUPPORTING_WM_CHECK"]) or ""))


def accessibility():
    """True: it is switched on. Without it only web pages have numbered items."""
    return quiet(["dbus-send", "--session", "--print-reply", "--reply-timeout=8000", "--dest=org.a11y.Bus", "/org/a11y/bus",
                  "org.freedesktop.DBus.Properties.Set", "string:org.a11y.Status", "string:IsEnabled",
                  "variant:boolean:true"], 10.0) is not None


def relay():
    launch("relay", [sys.executable, "-I", "-S", "-u", APP + "/relay.py"])
    wait_for("relay", lambda: port_open(RELAY), 15)


def chromium():
    launch("browser", [APP + "/chromium.sh", "about:blank"], cwd=HOME)
    wait_for("browser", lambda: isinstance(C.web(C.CDP, "/json/version", 1.0), dict), 45, 0.2)


def certificate():
    """For this session only, made in memory (/run/sbx is a RAM folder)."""
    ok = quiet(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes",
                "-sha256", "-days", "2", "-keyout", RUN + "/key", "-out", RUN + "/cert", "-subj", "/CN=localhost",
                "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1",
                "-addext", "basicConstraints=critical,CA:FALSE", "-addext", "extendedKeyUsage=serverAuth"], 20.0)
    if ok is None or not os.path.exists(RUN + "/cert"):
        raise Dead("controls")
    # one of its own for the computer service: it alone reads a tab as a list of rights
    write("token", secrets.token_urlsafe(32))
    write("token-computer", secrets.token_urlsafe(32))


def controller_env(name):
    mine = "%s/%s" % (TMP, name)
    env = environment(
        TMPDIR=mine + "/tmp", NOCA_SERVICE_TLS_CERT_FILE=RUN + "/cert", NOCA_SERVICE_TLS_KEY_FILE=RUN + "/key",
        NOCA_SERVICE_AUTH_TOKEN_FILE=RUN + ("/token-computer" if name == "computer" else "/token"),
        NOCA_SERVICE_AUTH_PUBLIC_DOCS="false")
    if name == "computer":
        env.update(COMPUTER_INTERACTION_HOST=C.HOST, COMPUTER_INTERACTION_PORT=str(C.COMPUTER),
                   VISUAL_STATE_TTL_MS="300000", SEMANTIC_STATE_TTL_MS="300000", NATIVE_LOOK_TTL_MS="300000",
                   COMPUTER_INTERACTION_LOG_LEVEL="WARNING")
    elif name == "browser":
        env.update(BROWSER_CDP_URL="http://%s:%d" % (C.HOST, C.CDP), BROWSER_CDP_LAUNCHER=APP + "/chromium.sh",
                   NOCA_LOG_DIR=mine + "/work", BROWSER_DOWNLOADS_PATH=HOME + "/Downloads",
                   BROWSER_USER_DATA_DIR=mine + "/profile", NOCA_BROWSER_ROOT=mine + "/browsers",
                   BROWSER_USE_CONFIG_DIR=mine + "/config", ANONYMIZED_TELEMETRY="false",
                   BROWSER_USE_CLOUD_SYNC="false", BROWSER_USE_VERSION_CHECK="false", BROWSER_USE_LOG_LEVEL="WARNING")
    else:
        env.update(TERMINAL_USE_LOG_LEVEL="WARNING")
    return env


def well(port):
    """(answers and is well, everything but accessibility is well)"""
    try:
        st, d = C.call(port, "GET", "/health/ready" if port == C.COMPUTER else "/health", limit=5)
    except (C.Err, OSError, ValueError):
        return False, False
    if port != C.COMPUTER:
        ok = st == 200 and C.dig(d, "status") == "healthy"
        return ok, ok
    if st == 200 and C.dig(d, "data", "ready") is True:
        return True, True
    rest = [c for c in C.dig(d, "data", "components") or [] if isinstance(c, dict)]
    others = [c.get("status") == "ready" or c.get("status") == "disabled"
              or c.get("name") == "physical_input" and c.get("status") == "degraded"
              for c in rest if c.get("name") != "semantic_worker"]
    return False, bool(others) and all(others) and len(others) < len(rest)


def controllers(see):
    """-> whether accessibility works."""
    for name in CONTROLLERS:
        launch("controls", ["%s/%s_controller" % (NOCA, name)], controller_env(name), "%s/%s/work" % (TMP, name), name)
    state = {"see": see, "since": None}

    def all_well():
        if not (well(C.BROWSER)[0] and well(C.TERMINAL)[0]):
            return False
        full, almost = well(C.COMPUTER)
        if full:
            return True
        if not almost:
            state["since"] = None
            return False
        state["since"] = state["since"] or time.monotonic()
        if see and time.monotonic() - state["since"] < SEE_S and time.monotonic() < T0 + START_S - 15:
            return False
        state["see"] = False
        return True

    wait_for("controls", all_well, START_S, 0.3)
    return state["see"]


def session():
    """One session of the browser service. It makes a tab of its own at the first
    use; that one goes to the front, and /run/sbx/tab remembers it."""
    try:
        st, d = C.call(C.BROWSER, "POST", "/session/initiate", {}, 30)
        number = C.dig(d, "session_id")
        if st != 200 or not isinstance(number, str) or not number.isdigit():
            raise Dead("controls")
        before = C.Tabs().read()
        st, _ = C.call(C.BROWSER, "POST", "/state/get_current_state", {"session_id": number}, 45)
        t = C.Tabs()
        after = t.read()
        new = [i for i in after if i not in before]
        if st != 200 or not after:
            raise Dead("controls")
        write("session", number)                                 # client.py answers from now on
        t.seen = list(after)
        t.go((new or after)[0])
    except (C.Err, OSError, ValueError, KeyError, TypeError):
        raise Dead("controls") from None


def start():
    folders()
    say(t="stage", p="screen")
    screen()
    bus()
    window_manager()
    see = accessibility()
    relay()
    say(t="stage", p="browser")
    chromium()
    say(t="stage", p="controls")
    certificate()
    see = controllers(see)
    write("see", "1" if see else "0")
    check()
    session()
    check()
    say(t="ready", proto=C.PROTO, see=see)


def watch():
    while True:
        time.sleep(0.25)
        if time.monotonic() - T0 >= HARD_S:
            say(t="end", why="time")
            end()
        for name, group in list(parts.items()):
            if any(p.poll() is not None for p, _ in group):
                say(t="dead", p=name)
                if name != "browser":
                    end(1)
                del parts[name]


def last_words(part):
    """Before `ready` no page was ever opened, so this is only our own programs
    talking. For the person who runs `tools/sandbox.sh setup`."""
    try:
        for _, path in parts.get(part, []):
            with open(path, "rb") as f:
                f.seek(max(0, os.path.getsize(path) - 600))
                text = "".join(c if " " <= c <= "~" or c == "\n" else "?" for c in f.read().decode("ascii", "replace"))
            os.write(2, ("%s: %s\n" % (os.path.basename(path), text.strip())).encode())
    except OSError:
        pass


def main():
    threading.Thread(target=life_line, daemon=True).start()
    try:
        start()
    except Dead as e:
        say(t="dead", p=str(e))
        last_words(str(e))
        end(1)
    watch()


if __name__ == "__main__":
    main()
