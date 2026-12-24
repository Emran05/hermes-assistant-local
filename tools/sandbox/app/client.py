#!/usr/bin/python3 -I
"""client.py: one step inside the sandbox computer. One JSON request on stdin,
one JSON answer on stdout, then it ends.

The Mac starts it with `docker exec`. Killing that call on the Mac does not stop
a program in here, so this one ends itself (an alarm) and holds a lock file: a
second copy never acts beside the first.

It talks to NVIDIA's three controllers over TLS with this session's token, and
to Chromium's debug port. What is really on the screen, how far the page is
scrolled and which tab is in front are asked from Chromium: browser-use also
lists what is up to 1,000 pixels off the screen, and v0.0.1 always reports the
scroll position as zero. Faults of v0.0.1 it hides: "up" scrolls down, a select
wants a number as text, a 200 that did nothing.

No text of a controller is ever passed on, only the words in ERRS: their
messages repeat what was typed. The first half is also used by start.py."""
import base64
import fcntl
import http.client
import json
import os
import re
import select
import shlex
import signal
import socket
import ssl
import struct
import subprocess
import sys
import time
import urllib.parse

PROTO = 1
RUN, HOME = "/run/sbx", "/home/sbx"
HOST = "127.0.0.1"
CDP, COMPUTER, BROWSER, TERMINAL = 35427, 8000, 8001, 8002
PROXY = "http://127.0.0.1:3128"
W, H = 1024, 768
ITEMS_MAX = TEXTS_MAX = 60
ROW_CHARS = 80
OPTIONS_MAX, OPTION_CHARS = 12, 40
TABS_MAX = 3
SETTLE_S = 0.7
BLANK_S = 2.0
SILENT_S = 15
RUN_S = 60
RUN_BYTES = 20000
LAST_S = 0.2                            # so long are words of an ended command waited for
SCROLL_PX = 600
ASK_MAX = 65536
MSG_MAX = 4 << 20
BODY_MAX = 16 << 20
PNG_MAX = 5 << 20                      # base64; the whole answer stays below 6 MB
CGROUP = "/sys/fs/cgroup"
ERRS = ("gone", "no_option", "use_type", "no_files", "no_move", "blocked", "unreachable",
        "slow", "unclear", "not_ready", "failed", "blank")
KEYS = set("abcdefghijklmnopqrstuvwxyz0123456789") | set(
    "enter tab escape space backspace delete insert up down left right home end "
    "pageup pagedown ctrl alt shift".split()) | {"f%d" % i for i in range(1, 13)}


class Err(Exception):
    """One of ERRS. `touched` False: surely nothing was done."""

    def __init__(self, word, touched=True):
        super().__init__(word)
        self.word, self.touched = word, touched


# ------------------------------------------------------- Chromium's debug port
# one list line of browser-use 0.11.11; group 4 is the id, 5 the tag
ROW = re.compile(r"^\t*(\|SHADOW\((open|closed)\)\|)?\*?(\|scroll element)?\[(\d+)\]<([a-z0-9-]+)")
TEXT_JS = """(()=>{const t0=performance.now(),W=innerWidth,H=innerHeight,out=[];let n=0;
const w=document.createTreeWalker(document.documentElement,NodeFilter.SHOW_TEXT);
for(let t;(t=w.nextNode());){if(performance.now()-t0>200||n>6000)break;
const s=t.data.replace(/\\s+/g,' ').trim();if(!s)continue;const p=t.parentElement;
if(!p||/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(p.tagName))continue;
const r=document.createRange();r.selectNodeContents(t);const b=r.getBoundingClientRect();
if(b.width<1||b.height<1||b.bottom<=0||b.top>=H||b.right<=0||b.left>=W)continue;
if(p.checkVisibility&&!p.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))continue;
out.push(s.slice(0,400));n+=s.length;}return out.join('\\n');})()"""


def web(port, path, limit=3.0):
    """GET on the debug port -> parsed JSON, text, or None."""
    c = http.client.HTTPConnection(HOST, port, timeout=limit)
    try:
        c.request("GET", path)
        r = c.getresponse()
        b = r.read(MSG_MAX)
        if r.status != 200:
            return None
        try:
            return json.loads(b)
        except ValueError:
            return b.decode("utf-8", "replace")
    except (OSError, http.client.HTTPException):
        return None
    finally:
        c.close()


def tabs(port):
    got = web(port, "/json/list")
    return [t for t in got if isinstance(t, dict) and t.get("type") == "page"] if isinstance(got, list) else []


def full_id(port, end):
    """The page state names a tab by the last 4 characters of its id; every
    command needs the whole id. None when it is unknown or not the only one."""
    hit = [t["id"] for t in tabs(port) if str(t.get("id", "")).endswith(end)] if end else []
    return hit[0] if len(hit) == 1 else None


class Page:
    def __init__(self, port, tab, limit=5.0):
        self.end, self.n, self.buf = time.monotonic() + limit, 0, b""
        self.s = socket.create_connection((HOST, port), timeout=limit)
        key = base64.b64encode(os.urandom(16)).decode()
        # no Origin header: Chromium refuses one it was not told about
        self.s.sendall(("GET /devtools/page/%s HTTP/1.1\r\nHost: %s:%d\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                        "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n" % (tab, HOST, port, key)).encode())
        while b"\r\n\r\n" not in self.buf:
            self._more()
        head, self.buf = self.buf.split(b"\r\n\r\n", 1)
        if b" 101 " not in head.split(b"\r\n", 1)[0]:
            raise OSError("debug port refused")

    def _more(self):
        left = self.end - time.monotonic()
        if left <= 0:
            raise TimeoutError
        self.s.settimeout(left)
        b = self.s.recv(65536)
        if not b:
            raise OSError("debug port closed")
        self.buf += b
        if len(self.buf) > MSG_MAX:
            raise OSError("debug answer too big")

    def _take(self, n):
        while len(self.buf) < n:
            self._more()
        b, self.buf = self.buf[:n], self.buf[n:]
        return b

    def _send(self, op, data):
        m = os.urandom(4)
        n = len(data)
        head = bytes([0x80 | op]) + (bytes([0x80 | n]) if n < 126 else b"\xfe" + struct.pack(">H", n) if n < 65536
                                     else b"\xff" + struct.pack(">Q", n))
        self.s.sendall(head + m + bytes(c ^ m[i & 3] for i, c in enumerate(data)))

    def _read(self):
        out = b""
        while True:
            a, b = self._take(2)
            n = b & 127
            n = struct.unpack(">H", self._take(2))[0] if n == 126 else struct.unpack(">Q", self._take(8))[0] if n == 127 else n
            if n > MSG_MAX:
                raise OSError("debug answer too big")
            d, op = self._take(n), a & 15
            if op == 8:
                raise OSError("debug port closed")
            if op == 9:
                self._send(10, d)
                continue
            if op == 10:
                continue
            out += d
            if a & 128:
                return json.loads(out)

    def ask(self, calls):
        """[(method, params)] in one go -> [result dict or None], same order."""
        ids = []
        for m, p in calls:
            self.n += 1
            ids.append(self.n)
            self._send(1, json.dumps({"id": self.n, "method": m, "params": p}).encode())
        got = {}
        while len(got) < len(ids):
            d = self._read()
            if d.get("id") in ids:
                got[d["id"]] = d.get("result")
        return [got[i] for i in ids]

    def metrics(self):
        """(pixels above, pixels below, width, height of what is shown)."""
        r = self.ask([("Page.getLayoutMetrics", {})])[0]
        v, c = r["cssVisualViewport"], r["cssContentSize"]
        top = max(0, round(v["pageY"]))
        return top, max(0, round(c["height"] - v["pageY"] - v["clientHeight"])), v["clientWidth"], v["clientHeight"]

    def where(self, ids, w, h):
        """{id: "on" | "above" | "below"} for ids Chromium knows and draws."""
        out = {}
        for i, r in zip(ids, self.ask([("DOM.getBoxModel", {"backendNodeId": i}) for i in ids])):
            if not r:
                continue
            q = r["model"]["border"]
            xs, ys = q[0::2], q[1::2]
            if max(xs) - min(xs) < 1 or max(ys) - min(ys) < 1:
                continue
            mid = (min(ys) + max(ys)) / 2
            if max(xs) <= 0 or min(xs) >= w:
                continue
            out[i] = "above" if max(ys) <= 0 or mid < 0 and max(ys) < 4 else "below" if min(ys) >= h else "on"
        return out

    def text(self):
        """The text really on the screen, read in a world the page cannot touch."""
        f = self.ask([("Page.getFrameTree", {})])[0]["frameTree"]["frame"]["id"]
        ctx = self.ask([("Page.createIsolatedWorld", {"frameId": f, "worldName": "hermes"})])[0]["executionContextId"]
        r = self.ask([("Runtime.evaluate", {"expression": TEXT_JS, "contextId": ctx, "returnByValue": True, "timeout": 1500})])[0]
        v = ((r or {}).get("result") or {}).get("value")
        return v if isinstance(v, str) else ""

    def close(self):
        try:
            self.s.close()
        except OSError:
            pass


# ------------------------------------------------------- NVIDIA's controllers
def dig(d, *path):
    for k in path:
        if isinstance(d, dict):
            d = d.get(k)
        elif isinstance(d, list) and isinstance(k, int) and k < len(d):
            d = d[k]
        else:
            return None
    return d


def call(port, method, path, body=None, limit=75.0, raw=False):
    """-> (status, parsed JSON or None; the bytes when `raw`). Trouble on the
    wire raises Err. Their texts stay in here."""
    with open(RUN + ("/token-computer" if port == COMPUTER else "/token")) as f:
        head = {"Authorization": "Bearer " + f.read().strip()}
    data = None
    if method == "POST":
        data = json.dumps(body or {}).encode()
        head["Content-Type"] = "application/json"
    c = http.client.HTTPSConnection(HOST, port, timeout=limit, context=ssl.create_default_context(cafile=RUN + "/cert"))
    sent = False
    try:
        c.connect()
        sent = True
        c.request(method, path, data, head)
        r = c.getresponse()
        b = r.read(BODY_MAX + 1)
    except TimeoutError:
        raise Err("slow", sent) from None
    except (OSError, http.client.HTTPException):
        raise Err("unclear" if sent and method == "POST" else "failed", sent) from None
    finally:
        c.close()
    if len(b) > BODY_MAX:
        raise Err("failed", sent)
    if raw:
        return r.status, b
    try:
        return r.status, json.loads(b)
    except (ValueError, RecursionError):
        return r.status, None


def browser(path, limit=75.0, **body):
    with open(RUN + "/session") as f:
        body["session_id"] = f.read().strip()
    return call(BROWSER, "POST", path, body, limit)


def did(st):
    """Browser service: 404 and 422 come before anything was touched, a 500 may
    have had an effect."""
    if st != 200:
        raise Err("gone", False) if st in (404, 422) else Err("unclear") if st >= 500 else Err("failed")


def visual():
    """A new picture of the whole screen -> (its state id, base64 or None)."""
    st = d = None
    for again in (0, 1):
        st, d = call(COMPUTER, "GET", "/screenshot/", limit=25)
        if st == 200 and isinstance(dig(d, "data", "state", "header", "state_id"), str):
            break
        if again:
            raise Err("failed", False)
        time.sleep(0.5)
    img = dig(d, "data", "state", "image") or {}
    b64, art = img.get("base64"), img.get("artifact_id")
    if not b64 and isinstance(art, str) and re.fullmatch(r"[A-Za-z0-9_.-]{1,200}", art):
        st, b = call(COMPUTER, "GET", "/artifacts/" + art, limit=25, raw=True)
        b64 = base64.b64encode(b).decode() if st == 200 else None
    return d["data"]["state"]["header"]["state_id"], b64 if isinstance(b64, str) and len(b64) <= PNG_MAX else None


def acted(st, d):
    """Computer service: HTTP 200 alone does not mean that it happened."""
    if st == 200:
        got = dig(d, "data", "results")
        if isinstance(got, list) and got and all(
                dig(r, "execution", "status") == "dispatched" and not dig(r, "error")
                and dig(r, "cleanup", "status") in ("not_needed", "completed") for r in got):
            return
        raise Err("unclear")
    if st in (500, 504) or dig(d, "error", "code") == "worker_restarted":
        raise Err("unclear")
    raise Err("failed", False)


def desk(path, **body):
    """One mouse or keyboard action, always on a new picture: a state id is good
    for one action. "Look again" and "busy" mean nothing was done: one more try."""
    for again in (0, 1):
        body["state_id"], body["deadline_ms"] = visual()[0], 30000
        st, d = call(COMPUTER, "POST", path, body, 40)
        if again or st not in (404, 409, 410, 429, 503) or dig(d, "error", "code") == "worker_restarted":
            break
        time.sleep(0.6)
    acted(st, d)


def spot(x, y):
    return {"point": {"space": "capture_px", "x": max(0, min(W - 1, round(x))), "y": max(0, min(H - 1, round(y)))}}


def press(*keys):
    if len(keys) == 1:
        desk("/keyboard/keyPress", target={"focused": True}, key=keys[0], presses=1)
    else:
        desk("/keyboard/hotkey", target={"focused": True}, keys=list(keys))


def front_window():
    """The active window as the X server knows it, or None."""
    try:
        st, d = call(COMPUTER, "GET", "/accessibility/windows?limit=100", limit=15)
    except Err:
        return None
    for r in dig(d, "data", "roots") or []:
        if st == 200 and isinstance(r, dict) and r.get("provider") == "linux-x11" and r.get("active") is True:
            return r
    return None


def is_chromium(root):
    return root is None or "chromium" in str(root.get("app_name") or "").lower() and root.get("transient") is not True


# ------------------------------------------------------- tabs
def debug_port():
    """"up", "gone" (nothing listens) or "slow" (silent for SILENT_S)."""
    end = time.monotonic() + SILENT_S
    while True:
        if isinstance(web(CDP, "/json/version", 2.0), dict):
            return "up"
        try:
            socket.create_connection((HOST, CDP), timeout=2.0).close()
        except ConnectionRefusedError:
            return "gone"
        except OSError:
            pass
        if time.monotonic() >= end:
            return "slow"
        time.sleep(0.3)


def is_web(url):
    return str(url or "").lower().startswith(("http://", "https://"))


class Tabs:
    """Which tab the browser service drives. It never says so itself, so the
    whole id is kept in /run/sbx/tab, with every tab ever seen (in that order)
    and the way back."""

    def __init__(self):
        try:
            with open(RUN + "/tab") as f:
                d = json.load(f)
        except (OSError, ValueError):
            d = {}
        self.tab = d.get("tab")
        self.seen, self.back = list(d.get("seen") or []), list(d.get("back") or [])
        self.pages = []

    def save(self):
        with open(RUN + "/tab.new", "w") as f:
            json.dump({"tab": self.tab, "seen": self.seen[-500:], "back": self.back[-20:]}, f)
        os.replace(RUN + "/tab.new", RUN + "/tab")

    def read(self):
        self.pages = [p for p in tabs(CDP) if isinstance(p.get("id"), str) and re.fullmatch(r"[A-Za-z0-9-]{4,64}", p["id"])]
        return [p["id"] for p in self.pages]

    def page(self):
        return next((p for p in self.pages if p["id"] == self.tab), None)

    def show(self):
        """In front of the others, with the keyboard in the page, not in the address field."""
        web(CDP, "/json/activate/" + self.tab)
        try:
            p = Page(CDP, self.tab, 3.0)
            try:
                p.ask([("Page.bringToFront", {})])
            finally:
                p.close()
        except (OSError, ValueError):
            pass

    def go(self, tab):
        """The service and the screen both change to this tab."""
        st, _ = browser("/navigation/switch_tab", target_id=tab)
        did(st)
        if self.tab and self.tab != tab:
            self.back.append(self.tab)
        self.tab = tab
        self.show()
        for i in self.read():                    # the service may have made a blank one on the way
            if i not in self.seen:
                self.seen.append(i)
        self.save()

    def revive(self):
        """Chromium is gone. The next browser call starts it again, through our
        chromium.sh; every tab is new then."""
        browser("/state/get_current_state", 70.0)
        ids = self.read()
        if not ids:
            raise Err("slow")
        self.seen, self.back, self.tab = list(ids), [], None
        self.go(ids[0])

    def settle(self):
        """Follow a tab that was opened, leave one that was closed, keep at most
        TABS_MAX. True: a new tab is now in front."""
        ids = self.read()
        if not ids:
            raise Err("slow")
        new, follow = [i for i in ids if i not in self.seen], False
        self.seen += new
        if new:
            self.save()
            if full_id(CDP, new[0][-4:]) != new[0]:       # two tabs with the same ending: no switch
                if self.tab in ids:
                    self.show()
                raise Err("unclear")
            try:
                self.go(new[0])                  # Chromium lists the newest first
            except Err:
                if self.tab in ids:
                    self.show()                  # list and picture stay the same page
                raise
            follow = True
        elif self.tab not in ids:
            old = [i for i in reversed(self.back) if i in ids]
            self.go(old[0] if old else ids[0])
            self.back = [i for i in self.back if i in ids]
        extra = len(self.pages) - TABS_MAX
        if extra > 0:
            can = sorted((p for p in self.pages if p["id"] != self.tab),
                         key=lambda p: (is_web(p.get("url")), self.seen.index(p["id"]) if p["id"] in self.seen else 0))
            for p in can[:extra]:                # empty ones first, then the oldest
                web(CDP, "/json/close/" + p["id"])
            time.sleep(0.2)
            self.read()
        self.save()
        return follow

    def close(self):
        """ctrl+w: this tab goes, the one before comes back."""
        ids, old = self.read(), self.tab
        back = [i for i in reversed(self.back) if i in ids and i != old] or [i for i in ids if i != old]
        if not back:                             # the last one: empty it instead
            did(browser("/navigation/go_to_url", url="about:blank")[0])
            return
        self.go(back[0])
        web(CDP, "/json/close/" + str(old))
        self.back = [i for i in self.back if i not in (old, back[0])]
        self.save()


# ------------------------------------------------------- the list
ATTRS = ("title type checked id name role value placeholder data-date-format alt aria-label aria-expanded data-state "
         "aria-checked aria-valuemin aria-valuemax aria-valuenow aria-placeholder pattern min max minlength maxlength step "
         "accept multiple inputmode autocomplete aria-autocomplete list data-mask data-inputmask data-datepicker format "
         "expected_format contenteditable pseudo selected expanded pressed disabled invalid valuemin valuemax valuenow "
         "keyshortcuts haspopup multiselectable required valuetext level busy live compound_components").split()
ATTR = re.compile(r"(?:^|\s)(%s)=" % "|".join(sorted(ATTRS, key=len, reverse=True)))
FRAME = re.compile(r"(\|[A-Za-z]|<[a-z!/]|\.\.\. \(|(Open Shadow|Closed Shadow|Shadow End)$|Empty DOM tree)")


def short(v, cap=ROW_CHARS):
    v = " ".join(str(v or "").split())
    return v if len(v) <= cap else v[:cap - 3].rstrip() + "..."


def attributes(s):
    """`title=Two words type=text` -> a dict. The values are not quoted, so this
    reads up to the next known name. The first of two wins."""
    out, m = {}, list(ATTR.finditer(s))
    for i, x in enumerate(m):
        v = s[x.end():m[i + 1].start() if i + 1 < len(m) else len(s)].strip()
        out.setdefault(x.group(1), "" if v == "''" else v)
    return out


def kind(tag, a):
    role, typ = a.get("role", "").lower(), a.get("type", "").lower()
    if tag == "select":
        return "select"
    if tag == "input":
        if typ in ("checkbox", "radio"):
            return "check" if typ == "checkbox" else "radio"
        if typ in ("button", "submit", "reset", "image", "file", "color"):
            return "button"
        if role not in ("button", "checkbox", "radio", "switch", "tab"):
            return "field"
    if tag == "textarea" or a.get("contenteditable", "false").lower() not in ("false", ""):
        return "field"
    for word, k in (("checkbox", "check"), ("switch", "check"), ("menuitemradio", "radio"), ("menuitemcheckbox", "check"),
                    ("menuitem", "item"), ("menu", "menu"), ("listbox", "menu"), ("radio", "radio"), ("tab", "tab"),
                    ("textbox", "field"), ("searchbox", "field"), ("combobox", "field" if tag == "input" else "button"),
                    ("option", "item"), ("treeitem", "item"), ("button", "button"), ("link", "link"), ("img", "image")):
        if role == word:
            return k
    return {"a": "link", "button": "button", "summary": "button", "img": "image", "svg": "image", "li": "item",
            "option": "item"}.get(tag, "other")


def read_list(text):
    """browser-use's list -> [["item", {...}] | ["text", str]] in page order.
    Only a line of the exact form is an item, and look_page() asks Chromium for
    every id, so page text that imitates a line gets nowhere."""
    out, open_items, known = [], [], set()
    for line in str(text or "").split("\n"):
        body = line.lstrip("\t")
        depth = len(line) - len(body)
        body = body.strip()
        if not body:
            continue
        m = ROW.match(line)
        if m or not FRAME.match(body):
            while open_items and open_items[-1][0] >= depth:
                open_items.pop()
        if m:
            i, tag = int(m.group(4)), m.group(5)
            if i in known or i > 1 << 31:
                continue
            known.add(i)
            a = attributes(line[m.end():].split(" />", 1)[0])
            it = {"id": i, "tag": tag, "a": a, "k": kind(tag, a), "text": ""}
            out.append(["item", it])
            open_items.append((depth, it))
        elif FRAME.match(body):
            continue
        else:
            it = open_items[-1][1] if open_items else None
            if it is not None and len(it["text"]) < ROW_CHARS:
                it["text"] = (it["text"] + " " + body).strip()
            else:
                out.append(["text", body])
    return out


def choices(a):
    m = re.search(r"options=(.*)\)\s*\Z", a.get("compound_components", ""))
    got = re.sub(r",format=[^|]*\Z", "", m.group(1)).split("|") if m else []
    return [x for x in got if x and not re.match(r"\.\.\. \d+ more options", x)]


def from_chromium(page, items):
    """The name a person reads beside a field, what is in it NOW, and all options
    of a select: from Chromium, because the list has neither name nor options and
    shows the value of the page's source, not what was typed or chosen since.
    Nothing found changes nothing."""
    ask, back = [], []
    for it in items:
        if it["k"] in ("field", "select") or it["k"] in ("check", "radio") and not it["a"].get("aria-label"):
            ask.append(("Accessibility.getPartialAXTree", {"backendNodeId": it["id"], "fetchRelatives": False}))
            back.append((it, "name"))
        if it["k"] == "select":
            ask.append(("DOM.describeNode", {"backendNodeId": it["id"], "depth": -1}))
            back.append((it, "options"))
    if not ask:
        return
    for (it, what), r in zip(back, page.ask(ask)):
        if what == "name":
            for n in dig(r, "nodes") or []:
                if isinstance(n, dict) and n.get("backendDOMNodeId") == it["id"]:
                    it["label"] = str(dig(n, "name", "value") or "")
                    it["now"] = str(dig(n, "value", "value") or "")
            continue
        found, todo = [], [dig(r, "node")]
        while todo and len(found) < OPTIONS_MAX:
            n = todo.pop(0)
            if not isinstance(n, dict):
                continue
            kids = n.get("children") or []
            if n.get("nodeName") == "OPTION":
                t = " ".join(" ".join(str(x.get("nodeValue") or "") for x in kids if isinstance(x, dict)).split())
                if t:
                    found.append(t)
            else:
                todo = kids + todo
        if found:
            it["o"] = found


def row_of(it, n):
    a, k = it["a"], it["k"]
    text = it["text"]
    if k in ("field", "select", "check", "radio"):
        names = [a.get("aria-label"), it.get("label"), a.get("placeholder"), a.get("aria-placeholder"), a.get("title"),
                 text, a.get("name"), a.get("id")]
    else:
        names = [text if len(text) > 2 or not a.get("aria-label") else "", a.get("aria-label"), a.get("title"), a.get("alt"),
                 a.get("value"), a.get("placeholder"), "File" if a.get("type") == "file" else "", a.get("name"), a.get("id")]
    row = {"n": n, "k": k, "t": short(next((x for x in names if x and x.strip()), ""))}
    if k in ("field", "select"):
        if a.get("type", "").lower() != "password":
            row["v"] = short(it.get("now", a.get("value", "")))
        if k == "select":
            row["o"] = [short(x, OPTION_CHARS) for x in (it.get("o") or choices(a))][:OPTIONS_MAX]
    elif k in ("check", "radio"):
        on = (a.get("checked") or a.get("aria-checked") or a.get("selected") or "").lower()
        row["v"] = "on" if on in ("true", "checked") else "off"
    return row


def new_look(src, see):
    return {"src": src, "url": None, "title": None, "see": see, "above": 0, "below": 0, "above_n": 0, "below_n": 0,
            "tabs": 0, "follow": False, "rows": [], "more": 0, "png": None}


def number(lk, found):
    """found: [("text", str) | ("item", row without n, map entry)] on the screen, in order."""
    items, n, texts = {}, 0, 0
    for f in found:
        if f[0] == "text":
            if texts < TEXTS_MAX:
                texts += 1
                lk["rows"].append({"t": short(f[1])})
        elif n < ITEMS_MAX:
            n += 1
            lk["rows"].append(dict(f[1], n=n))
            items[str(n)] = f[2]
        else:
            lk["more"] += 1
    return items


def look_page(lk, tab):
    """Fill lk; -> (items for the map, the document's id)."""
    st, d = browser("/state/get_current_state", 45.0)
    if st != 200:
        raise Err("slow")
    entries = read_list(dig(d, "result", "interactive_elements"))
    page = Page(CDP, tab, 8.0)
    try:
        doc = dig(page.ask([("Page.getFrameTree", {})])[0], "frameTree", "frame", "loaderId")
        lk["above"], lk["below"], w, h = page.metrics()
        its = [e[1] for e in entries if e[0] == "item"]
        where = page.where([i["id"] for i in its], w, h) if its else {}
        on = [i for i in its if where.get(i["id"]) == "on"]
        lk["above_n"] = sum(v == "above" for v in where.values())
        lk["below_n"] = sum(v == "below" for v in where.values())
        shown = " ".join(page.text().split())
        try:
            from_chromium(page, on[:ITEMS_MAX])
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            pass
    finally:
        page.close()
    found = []
    for what, x in entries:
        if what == "item":
            if where.get(x["id"]) == "on":
                found.append(("item", row_of(x, 0), {"id": x["id"], "k": x["k"], "file": x["a"].get("type", "").lower() == "file"}))
        else:
            t = " ".join(x.split())
            if len(t) > 1 and t[:40] in shown:
                found.append(("text", t))
    return number(lk, found), doc


WINDOW_KINDS = (("password", "field"), ("menu item", "item"), ("check", "check"), ("radio", "radio"), ("link", "link"),
                ("combo", "button"), ("button", "button"), ("entry", "field"), ("text box", "field"), ("textbox", "field"),
                ("editable", "field"), ("terminal", "field"), ("tab list", ""), ("tab", "tab"), ("menu bar", ""),
                ("menu", "menu"), ("list item", "item"), ("tree item", "item"), ("cell", "item"), ("option", "item"),
                ("icon", "image"), ("image", "image"), ("slider", "other"), ("spin", "field"))


def look_window(lk):
    st, d = call(COMPUTER, "POST", "/accessibility/snapshot",
                 {"scope": {"type": "active_window"}, "view": "actionable", "retain": True,
                  "max_nodes": 1000, "max_depth": 25, "deadline_ms": 10000}, 20)
    if st != 200:
        if st == 503:
            lk["see"] = False
        return {}, None
    found = []
    for n in dig(d, "data", "state", "outline") or []:
        if not isinstance(n, dict) or not isinstance(n.get("ref"), str):
            continue
        said = {k: str(n[k].get("value")) for k in ("name", "value", "text", "description")
                if isinstance(n.get(k), dict) and n[k].get("status") == "present" and n[k].get("value") is not None}
        b = n.get("bounds") if isinstance(n.get("bounds"), dict) else None
        try:
            mid = (b["x"] + b["width"] / 2, b["y"] + b["height"] / 2) if b else None
        except (KeyError, TypeError):
            mid = None
        if mid is None or not (0 <= mid[0] < W and 0 <= mid[1] < H):
            continue
        role = re.sub(r"[_-]+", " ", str(n.get("role") or "")).lower()
        acts = [x for x in n.get("actions") or [] if isinstance(x, str)]
        k = next((k for w, k in WINDOW_KINDS if w in role), None)
        if k is None:
            k = "other" if {"press", "invoke", "select"} & set(acts) else ""
        name = said.get("name") or said.get("text") or said.get("description") or said.get("value") or ""
        if not k:
            if role in ("label", "text", "static text", "paragraph", "heading", "static") and name.strip():
                found.append(("text", name))
            continue
        row = {"n": 0, "k": k, "t": short(name)}
        if k == "field":
            row["v"] = short(said.get("value") or said.get("text") or "")
        elif k in ("check", "radio"):
            row["v"] = "on" if {"checked", "selected", "pressed"} & set(map(str, n.get("states") or [])) else "off"
        found.append(("item", row, {"ref": n["ref"], "k": k, "file": False, "x": mid[0], "y": mid[1],
                                    "full": bool(row.get("v")) and k == "field",
                                    "act": next((x for x in ("press", "invoke", "select", "expand", "show_menu") if x in acts), None)}))
    return number(lk, found), dig(d, "data", "state", "header", "state_id")


# ------------------------------------------------------- one step
class Step:
    def __init__(self, pic):
        self.pic, self.tabs = pic, Tabs()
        try:
            with open(RUN + "/see") as f:
                self.see = f.read().strip() != "0"
        except OSError:
            self.see = True
        # the numbers of the last look are good for one call only
        try:
            with open(RUN + "/map.json") as f:
                self.map = json.load(f)
            os.unlink(RUN + "/map.json")
        except (OSError, ValueError):
            self.map = {}
        self.was_blank_on_purpose = False

    # ---- look
    def look(self, follow=False):
        port = debug_port()
        if port == "slow":
            raise Err("slow")
        if port == "gone":
            self.tabs.revive()
        follow = self.tabs.settle() or follow
        root = front_window()
        page = self.tabs.page() or {}
        src = "window" if not is_chromium(root) else "page" if is_web(page.get("url")) else "blank"
        lk = new_look(src, self.see)
        items, doc, late = {}, None, None
        lk["follow"], lk["tabs"] = follow, sum(is_web(p.get("url")) or p["id"] == self.tabs.tab for p in self.tabs.pages)
        if src == "page":
            try:
                items, doc = look_page(lk, self.tabs.tab)
            except (Err, OSError, ValueError, KeyError, TypeError, AttributeError, IndexError):
                late = "slow"                    # the picture still comes
            self.tabs.read()
            page = self.tabs.page() or page
            lk["url"], lk["title"] = str(page.get("url") or "")[:2000], str(page.get("title") or "")[:500]
        elif src == "window":
            if self.see:
                items, doc = look_window(lk)
            lk["title"] = str(root.get("title") or root.get("app_name") or "")[:500]
        if self.pic:
            try:
                lk["png"] = visual()[1]
            except Err:
                pass
        with open(RUN + "/map.json.new", "w") as f:
            json.dump({"src": src, "tab": self.tabs.tab, "doc": doc, "items": items}, f)
        os.replace(RUN + "/map.json.new", RUN + "/map.json")
        return lk, late

    def look_back(self):
        """A look that brings a page back when it went away by itself."""
        lk, late = self.look()
        if lk["src"] != "blank" or self.map.get("src") != "page" or self.was_blank_on_purpose:
            return lk, late
        time.sleep(BLANK_S)
        lk, late = self.look(lk["follow"])
        old = self.map.get("tab")
        if lk["src"] == "blank" and old != self.tabs.tab and old in self.tabs.read():
            self.tabs.go(old)
            lk, late = self.look()
        return lk, "blank" if lk["src"] == "blank" else late

    # ---- act
    def item(self, n):
        it = dig(self.map, "items", str(n))
        if not isinstance(it, dict):
            raise Err("gone", False)
        if it["file"]:
            raise Err("no_files", False)
        if self.map.get("src") == "page":
            # Chromium's numbers belong to one document. Another one may use them again.
            now = None
            try:
                p = Page(CDP, self.map["tab"], 5.0)
                try:
                    now = dig(p.ask([("Page.getFrameTree", {})])[0], "frameTree", "frame", "loaderId")
                finally:
                    p.close()
            except (OSError, ValueError, KeyError):
                pass
            if now != self.map.get("doc") or self.map.get("tab") != self.tabs.tab:
                raise Err("gone", False)
        return it

    def click(self, a):
        if "n" not in a:
            desk("/mouse/click", target=spot(a["x"] * (W - 1) / 1000, a["y"] * (H - 1) / 1000), button="left", count=1)
            return
        it = self.item(a["n"])
        if self.map["src"] == "page":
            if it["k"] == "select":
                raise Err("use_type", False)
            did(browser("/interaction/click_element", index=it["id"])[0])
            return
        if it.get("act"):
            st, d = call(COMPUTER, "POST", "/accessibility/action",
                         {"state_id": self.map["doc"], "deadline_ms": 30000,
                          "action": {"action": it["act"], "target": {"ref": it["ref"]}}}, 40)
            if st in (404, 409, 410):
                raise Err("gone", False)
            if st not in (400, 403, 422):
                return acted(st, d)
        desk("/mouse/click", target=spot(it["x"], it["y"]), button="left", count=1)

    def choose(self, it, text):
        """A select: find the option by its words, send its number as text."""
        st, d = browser("/interaction/get_dropdown_options", index=it["id"])
        did(st)
        got = dig(d, "result", "options")
        try:
            got = json.loads(got) if isinstance(got, str) else got
        except ValueError:
            got = None
        opts = [(" ".join(str(o.get("text") or o.get("value") or "").split()), o.get("index"))
                for o in got or [] if isinstance(o, dict)]
        want = " ".join(text.split())
        cut = want[:-3].rstrip() if want.endswith("...") else None      # as long names are shown in the list
        hit = [i for t, i in opts if t == want] or [i for t, i in opts if t.casefold() == want.casefold()] \
            or [i for t, i in opts if cut and t.startswith(cut)]
        if not hit or not want:
            raise Err("no_option", False)
        st, d = browser("/interaction/select_dropdown_option", index=it["id"], option_index=str(hit[0]))
        did(st)
        if str(dig(d, "result", "success")).lower() != "true":           # "false" also comes with a 200
            raise Err("failed")

    def type(self, a):
        text, enter = a["text"], a.get("enter") is True
        if "n" not in a:
            if text:
                desk("/keyboard/type", target={"focused": True}, text=text, interval_ms=0)
            if enter:
                press("enter")
            return
        it = self.item(a["n"])
        if self.map["src"] == "page":
            if it["k"] == "select":
                return self.choose(it, text)
            did(browser("/interaction/input_text", 120.0, index=it["id"], text=text + ("\n" if enter else ""))[0])
            return
        desk("/mouse/click", target=spot(it["x"], it["y"]), button="left", count=1)
        if it["full"]:
            press("ctrl", "a")
        if text:
            desk("/keyboard/type", target={"focused": True}, text=text, interval_ms=0)
        if enter:
            press("enter")

    def key(self, a):
        keys = a["keys"]
        if self.map.get("src") != "window" and keys in (["alt", "left"], ["ctrl", "w"]):
            if keys[1] == "w":
                self.tabs.close()
                self.was_blank_on_purpose = True
            else:
                did(browser("/navigation/go_back")[0])
                self.was_blank_on_purpose = True
            return
        self.was_blank_on_purpose = keys in (["ctrl", "t"], ["ctrl", "n"], ["alt", "f4"])
        press(*keys)

    def scroll(self, a):
        if not is_chromium(front_window()):
            desk("/mouse/scroll", target=spot(W / 2, H / 2), direction=a["dir"], amount=5)
            time.sleep(SETTLE_S)
            return
        before = self.place()
        # v0.0.1: a negative y also goes down. One down and 601 up is 600 up
        xy = {"x": 0, "y": SCROLL_PX} if a["dir"] == "down" else {"x": SCROLL_PX + 1, "y": 1}
        did(browser("/interaction/scroll", **xy)[0])
        time.sleep(SETTLE_S)
        if before is not None and self.place() == before:
            raise Err("no_move")

    def place(self):
        """Where the page is: its scroll position, and the words on the screen
        for a page that scrolls inside a box of its own."""
        try:
            p = Page(CDP, self.tabs.tab, 5.0)
            try:
                return p.metrics()[0], p.text()
            finally:
                p.close()
        except (OSError, ValueError, KeyError, TypeError):
            return None

    def open_url(self, a):
        u = a["url"]
        try:
            p = urllib.parse.urlsplit(u)
            good = p.scheme in ("http", "https") and p.hostname and "@" not in p.netloc
        except ValueError:
            good = False
        if not good or any(ord(c) < 33 for c in u):
            raise Err("blocked", False)
        st, _ = browser("/navigation/go_to_url", url=u)
        self.tabs.show()
        if st != 200:
            raise Err("unreachable")

    def run(self, a):
        """-> (output, exit code or None, cut). The command runs under runner()
        below, so nothing it does can hold NVIDIA's shared shell or its reader."""
        cmd = " ".join([shlex.quote(sys.executable), "-I", "-S", shlex.quote(os.path.abspath(__file__)), "runner",
                        str(RUN_S), str(RUN_BYTES), base64.b64encode(a["command"].encode("utf-8", "replace")).decode()])
        st, d = call(TERMINAL, "POST", "/command/execute",
                     {"command": cmd, "timeout": RUN_S + 10, "working_directory": HOME}, RUN_S + 20)
        if st != 200 or not isinstance(d, dict):
            raise Err("unclear" if st >= 500 and st != 503 else "failed")
        if str(d.get("error") or "").startswith("Command timed out"):
            return "", 124, False
        try:
            r = json.loads(d["output"])
            out, code, cut = base64.b64decode(r["out"], validate=True), int(r["code"]), r["cut"] is True
        except (KeyError, TypeError, ValueError):
            raise Err("unclear") from None
        out = out.decode("utf-8", "ignore").replace("\r\n", "\n").replace("\r", "\n")
        return out, None if cut and code == 141 else code, cut       # 141: we had enough, not a failure

    def act(self, a):
        """-> (out, code, cut)."""
        if a["action"] not in ("run", "wait"):
            port = debug_port()
            if port == "slow":
                raise Err("slow", False)
            if port == "gone":
                self.tabs.revive()
                if a["action"] != "open_url":
                    raise Err("gone", False)
            if self.tabs.tab not in self.tabs.read():
                self.tabs.settle()               # else the service would make a tab of its own
        if a["action"] == "wait":
            time.sleep(a["seconds"])
        elif a["action"] == "run":
            return self.run(a)
        else:
            getattr(self, a["action"])(a)
        return None, None, False


def runner(limit, most, command):
    """`client.py runner …`, started by the shared shell for one command. The
    answer is one line of ASCII, whatever the command wrote. It comes when the
    command itself ends: a program it left in the background goes on, and what
    that one still writes is read and thrown away, so it does not break. Over
    the time limit all of it is ended, and what it wrote until then is kept."""
    r, w = os.pipe()
    p = subprocess.Popen(["/bin/bash", "-c", command], stdin=subprocess.DEVNULL, stdout=w, stderr=w,
                         env=dict(os.environ, http_proxy=PROXY, https_proxy=PROXY), start_new_session=True)
    os.close(w)
    os.set_blocking(r, False)
    out, end, last, code = b"", time.monotonic() + limit, None, None
    while r is not None:
        now = time.monotonic()
        if code is None:
            code = p.poll()
            if code is not None:
                last = now + LAST_S              # what is on its way still counts
        if code is None and now >= end:
            code = 124
            for sig, wait in ((signal.SIGTERM, 2), (signal.SIGKILL, 2)):
                try:
                    os.killpg(p.pid, sig)
                    p.wait(wait)
                except (OSError, subprocess.TimeoutExpired):
                    pass
            last = time.monotonic() + LAST_S
        if select.select([r], [], [], 0.05)[0]:
            b = os.read(r, 65536)
            out += b
            if not b or len(out) > most:
                os.close(r)                      # its end, or enough: a loud one ends by itself now
                r = None
        elif last is not None and time.monotonic() >= last:
            break
    if r is not None:                            # somebody in the background still holds it
        os.set_blocking(r, True)
        subprocess.Popen(["/bin/cat"], stdin=r, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                         start_new_session=True)
    while code is None:
        try:
            code = p.wait(max(0.1, end - time.monotonic()))
        except subprocess.TimeoutExpired:
            code = 124
            try:
                os.killpg(p.pid, signal.SIGKILL)
            except OSError:
                pass
    return json.dumps({"out": base64.b64encode(out[:most]).decode(), "code": code if code >= 0 else 128 - code,
                       "cut": len(out) > most})


def good_action(a):
    """The forms of the contract, nothing else. The Mac checked them already."""
    def num(v, lo, hi):
        return isinstance(v, (int, float)) and not isinstance(v, bool) and lo <= v <= hi

    if not isinstance(a, dict):
        return False
    k = a.get("action")
    if "n" in a and not (isinstance(a["n"], int) and num(a["n"], 1, ITEMS_MAX)):
        return False
    if k == "click":
        return "n" in a or num(a.get("x"), 0, 1000) and num(a.get("y"), 0, 1000)
    if k == "type":
        return isinstance(a.get("text"), str)
    if k == "key":
        return isinstance(a.get("keys"), list) and 1 <= len(a["keys"]) <= 3 and all(x in KEYS for x in a["keys"] if isinstance(x, str)) \
            and all(isinstance(x, str) for x in a["keys"])
    if k == "scroll":
        return a.get("dir") in ("up", "down")
    if k in ("open_url", "run"):
        return isinstance(a.get("url" if k == "open_url" else "command"), str)
    return k == "wait" and num(a.get("seconds"), 1, 10)


def room():
    out = {}
    for k, name in (("pids", "pids.current"), ("mem", "memory.current")):
        try:
            with open(os.path.join(CGROUP, name)) as f:
                out[k] = int(f.read())
        except (OSError, ValueError):
            out[k] = None
    return out


def answer(ok, err=None, **more):
    out = {"v": PROTO, "ok": ok, "err": err, "out": None, "code": None, "cut": False,
           "ms": {"do": None, "look": None}, "room": room(), "look": None}
    out.update(more)
    return json.dumps(out, separators=(",", ":")).encode()


def finish(b):
    """The whole answer or nothing. Nobody reads any more: end anyway."""
    signal.signal(signal.SIGALRM, lambda *_: os._exit(0))
    signal.alarm(10)
    try:
        while b:
            b = b[os.write(1, b):]
    except OSError:
        pass
    os._exit(0)


def too_late(*_):
    finish(b'{"v":1,"ok":false,"err":"slow"}')


def step(req):
    s = Step(req.get("pic") is not False)
    t0, ok, err, out, code, cut = time.monotonic(), True, None, None, None, False
    if req["op"] == "act":
        a = req["a"]
        try:
            out, code, cut = s.act(a)
            if a["action"] == "run" and code in (124, 137):
                ok, err = False, "slow"
            touched = True
        except Err as e:
            ok, err, touched = False, e.word, e.touched
        except (OSError, ValueError, KeyError, TypeError, AttributeError, IndexError, http.client.HTTPException):
            ok, err, touched = False, "failed", True
        done = time.monotonic()
        if touched and a["action"] not in ("wait", "scroll"):
            time.sleep(SETTLE_S)
    else:
        done = t0
    t1, lk = time.monotonic(), None
    try:
        lk, late = s.look_back()
    except Err as e:
        late = e.word
    except (OSError, ValueError, KeyError, TypeError, AttributeError, IndexError, http.client.HTTPException):
        late = "failed"
    if late and err is None:
        ok, err = False, late
    ms = {"do": round((done - t0) * 1000), "look": round((time.monotonic() - t1) * 1000)}
    return answer(ok, err, out=out, code=code, cut=cut, ms=ms, look=lk)


def main():
    signal.signal(signal.SIGALRM, too_late)
    signal.alarm(10)                             # until the request says how long it may take
    lock = os.open(RUN + "/step.lock", os.O_RDWR | os.O_CREAT | os.O_CLOEXEC, 0o600)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        finish(b'{"v":1,"ok":false,"err":"not_ready"}')
    raw = sys.stdin.buffer.read(ASK_MAX + 1)
    try:
        req = json.loads(raw) if len(raw) <= ASK_MAX else None
    except (ValueError, RecursionError):
        req = None
    if (not isinstance(req, dict) or req.get("v") != PROTO or req.get("op") not in ("look", "act")
            or isinstance(req.get("t"), bool) or not isinstance(req.get("t"), int) or not 1 <= req["t"] <= 200
            or req["op"] == "act" and not good_action(req.get("a"))):
        finish(answer(False, "failed"))
    signal.alarm(req["t"])
    if not os.path.exists(RUN + "/session"):
        finish(b'{"v":1,"ok":false,"err":"not_ready"}')
    finish(step(req))


if __name__ == "__main__":
    if sys.argv[1:2] == ["runner"]:
        print(runner(int(sys.argv[2]), int(sys.argv[3]), base64.b64decode(sys.argv[4]).decode("utf-8", "replace")))
    else:
        main()
