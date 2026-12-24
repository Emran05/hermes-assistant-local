#!/usr/bin/env python3
"""Sandbox computer: the gate (tools/sandbox/app/gate.py) and the relay.

The gate is the sandbox's only way out, so the shipped file is tested, not a
copy. Part A calls its pure functions. Part B runs the REAL program as its own
process on a unix socket in a scratch folder: a small driver replaces only the
outside world, that is the name lookup (a table; it can give another answer
every time) and the last step of a connection (the address asked for is written
down, then a listener on 127.0.0.1 answers instead). So "which address was
dialled" is what the program really asked the system for.

No network, no container, no Docker. The gate's own resolve() and
open_connection() are not replaced."""
import importlib.util
import ipaddress
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get("HERMES_REPO") or os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
APP = os.path.join(REPO, "tools", "sandbox", "app")
GATE, RELAY = os.path.join(APP, "gate.py"), os.path.join(APP, "relay.py")
OK = BAD = 0


def ck(label, cond, extra=""):
    global OK, BAD
    if cond:
        OK += 1
    else:
        BAD += 1
        print("  FAIL %s  %s" % (label, str(extra)[:400]))


def load(path, name):
    s = importlib.util.spec_from_file_location(name, path)
    m = importlib.util.module_from_spec(s)
    s.loader.exec_module(m)
    return m


g = load(GATE, "sbx_gate")
TMP = tempfile.mkdtemp(prefix="sg")          # short: a unix socket path has 104 characters at most

# ---------------------------------------------------------------- A. pure parts
print("A. addresses, names, requests")

PRIVATE = {
    "this network": ["0.0.0.0", "0.1.2.3", "0.255.255.255"],
    "OrbStack's own range": ["0.250.250.1", "0.250.250.200", "0.250.250.254"],
    "private 10": ["10.0.0.0", "10.0.0.1", "10.255.255.255"],
    "carrier": ["100.64.0.0", "100.100.100.100", "100.127.255.255"],
    "loopback": ["127.0.0.0", "127.0.0.1", "127.1.2.3", "127.255.255.255"],
    "link-local and cloud metadata": ["169.254.0.1", "169.254.169.254", "169.254.255.255"],
    "private 172": ["172.16.0.1", "172.17.0.1", "172.31.255.255"],
    "protocol block": ["192.0.0.1", "192.0.0.8", "192.0.0.170", "192.0.0.255"],
    "documentation": ["192.0.2.1", "198.51.100.7", "203.0.113.9"],
    "AS112 and AMT": ["192.31.196.1", "192.52.193.1", "192.175.48.1"],
    "6to4 relay": ["192.88.99.1"],
    "private 192": ["192.168.0.1", "192.168.1.1", "192.168.215.1", "192.168.255.255"],
    "benchmark": ["198.18.0.1", "198.19.255.255"],
    "multicast": ["224.0.0.1", "224.0.0.251", "239.255.255.250", "239.255.255.255"],
    "reserved": ["240.0.0.1", "250.1.2.3", "255.255.255.254", "255.255.255.255"],
}
PUBLIC = ["1.1.1.1", "8.8.8.8", "9.255.255.255", "11.0.0.0", "100.63.255.255", "100.128.0.0",
          "126.255.255.255", "128.0.0.1", "169.253.255.255", "169.255.0.0", "172.15.255.255",
          "172.32.0.0", "192.0.1.0", "192.167.255.255", "192.169.0.0", "198.17.255.255",
          "198.20.0.0", "223.255.255.255"]
for kind, addrs in PRIVATE.items():
    ck("refused: " + kind, not any(g.public(a) for a in addrs), [a for a in addrs if g.public(a)])
ck("public neighbours pass", all(g.public(a) for a in PUBLIC), [a for a in PUBLIC if not g.public(a)])
ODD = ["::1", "::", "::ffff:127.0.0.1", "::ffff:1.1.1.1", "2606:4700:4700::1111", "fe80::1", "fc00::1",
       "64:ff9b::7f00:1", "2002:7f00:1::", "127.1", "1.1.1", "2130706433", "0x7f000001", "0177.0.0.1",
       "01.1.1.1", "1.1.1.1 ", " 1.1.1.1", "1.1.1.1/32", "1.1.1.1\n", "", "localhost", None]
ck("no other form of an address passes", not any(g.public(a) for a in ODD), [a for a in ODD if g.public(a)])
# every range the standard library calls special is refused, whichever Python runs it
edge = [str(ipaddress.ip_address(int(n.network_address) + k)) for n in g.DENY for k in (0, 1)]
edge += [str(n.broadcast_address) for n in g.DENY]
ck("both ends of every listed range", not any(g.public(a) for a in edge), [a for a in edge if g.public(a)])

ck("extra networks", str(g.extra_networks('{"deny":["8.8.8.5/24"]}')[0]) == "8.8.8.0/24"
   and not g.public("8.8.8.8", g.extra_networks('{"deny":["8.8.8.5/24"]}')) and g.public("8.8.8.8"))
for bad in ("", "x", "[]", "{}", '{"deny":"1.1.1.0/24"}', '{"deny":["fe80::/10"]}', '{"deny":["nonsense"]}',
            '{"deny":%s}' % json.dumps(["1.1.1.%d/32" % i for i in range(65)])):
    try:
        g.extra_networks(bad)
        ck("bad settings refused", False, bad)
    except (ValueError, KeyError, TypeError):
        ck("bad settings refused", True)

P = g.parse_head
ck("CONNECT", P(b"CONNECT Example.com:443 HTTP/1.1\r\nHost: x") == ("example.com", 443, None))
ck("CONNECT to 80", P(b"CONNECT example.com:80 HTTP/1.0") == ("example.com", 80, None))
ck("a final dot is the same name", P(b"CONNECT example.com.:443 HTTP/1.1") == ("example.com", 443, None))
ck("many final dots too", P(b"CONNECT example.com..:443 HTTP/1.1") == ("example.com", 443, None))
ck("punycode passes as written", P(b"CONNECT xn--bcher-kva.example.com:443 HTTP/1.1")[0] == "xn--bcher-kva.example.com")
NAMES = ["127.0.0.1", "1.1.1.1", "1.1.1.1.", "127.1", "2130706433", "0x7f000001", "0x7f.1", "0177.0.0.1", "017700000001",
         "[::1]", "[::ffff:127.0.0.1]", "::1", "[fe80::1%25eth0]", "[2606:4700:4700::1111]",
         "localhost", "localhost.", "LOCALHOST", "foo", "gate", "sandbox", "a.localhost", "x.local", "nas.lan", "router.home",
         "host.docker.internal", "HOST.DOCKER.INTERNAL", "gateway.docker.internal", "host.internal", "x.orb.local",
         "1.0.168.192.in-addr.arpa", "db.corp", "x.private", "x.test", "x.invalid", "x.example", "abc.onion", "x.intranet",
         "a..b.com", ".example.com", "-", "a b.com", "ex\tample.com", "example.com%2f.evil.com",
         "example.com%00.evil.com", "exa$mple.com", "example.c", "example.1", "x" * 64 + ".com", "a." * 130 + "com",
         "example.com@evil.com", "user:pw@example.com", "example.com/", "example.com#", "example.com?"]
for h in NAMES:
    r = P(("CONNECT %s:443 HTTP/1.1" % h).encode())
    ck("CONNECT refuses %r" % h[:40], r in ("name", "form"), r)
    r = P(("GET http://%s/ HTTP/1.1" % h).encode())
    ck("plain http refuses %r" % h[:40], r in ("name", "form", "port")
       or (h in ("example.com/", "example.com#", "example.com?") and r[0] == "example.com"), r)
ck("a name in other letters", P("CONNECT ex\u00e4mple.com:443 HTTP/1.1".encode()) == "form")
for p in (0, 22, 25, 53, 81, 444, 7788, 8080, 8081, 9119, 35427, 65536, 99999):
    ck("port %d" % p, P(b"CONNECT example.com:%d HTTP/1.1" % p) == "port")
ck("port form", P(b"CONNECT example.com:443443 HTTP/1.1") == "form" and P(b"CONNECT example.com HTTP/1.1") == "form"
   and P(b"CONNECT example.com:-443 HTTP/1.1") == "form")
r = P(b"GET http://example.com/a?b=1 HTTP/1.1\r\nHost: 127.0.0.1\r\nProxy-Authorization: x\r\n"
      b"Proxy-Connection: keep-alive\r\nAccept: */*\r\nConnection: keep-alive")
ck("plain http is rewritten", r[:2] == ("example.com", 80)
   and r[2] == b"GET /a?b=1 HTTP/1.1\r\nHost: example.com\r\nAccept: */*\r\nConnection: close\r\n\r\n", r)
ck("a question mark without a path", P(b"GET http://example.com?q=1 HTTP/1.1")[2].startswith(b"GET /?q=1 HTTP/1.1\r\n"))
ck("plain http on 443", P(b"GET http://example.com:443/ HTTP/1.1") == "port")
ck("https in clear", P(b"GET https://example.com/ HTTP/1.1") == "form")
ck("no full address", P(b"GET / HTTP/1.1\r\nHost: example.com") == "form")
ck("a bare line feed", P(b"GET http://example.com/ HTTP/1.1\r\nA: b\nHost: q") == "form")
ck("a bare return", P(b"GET http://example.com/ HTTP/1.1\r\nA: b\rHost: q") == "form")
ck("a folded line", P(b"GET http://example.com/ HTTP/1.1\r\nA: b\r\n c") == "form")
ck("a nul", P(b"CONNECT example.com:443 HTTP/1.1\r\nA:\0") == "form")
ck("a line without a colon", P(b"GET http://example.com/ HTTP/1.1\r\nHost example.com") == "form")
ck("bytes that are not ASCII", P(b"GET http://example.com/ HTTP/1.1\r\nA: \xff") == "form")
ck("a backslash trick", P(rb"GET http://example.com\@127.0.0.1/ HTTP/1.1") in ("name", "form"))
ck("two requests in one line", P(b"CONNECT example.com:443 HTTP/1.1 HTTP/1.1") == "form" and P(b"") == "form")

# a refusal says WHICH name, when there is one: the model and the owner read it
A = g.asked
ck("a refused name is known", [A(("CONNECT %s:443 HTTP/1.1" % n).encode()) for n in ("router.local", "X.Internal.", "a.home", "example.com")]
   == ["router.local", "x.internal", "a.home", "example.com"]
   and [A(("GET http://%s/a?b HTTP/1.1\r\nHost: q" % n).encode()) for n in ("a.test", "example.example", "example.com:443")]
   == ["a.test", "example.example", "example.com"])
ck("an address or nonsense is no name", not any(A(("CONNECT %s:443 HTTP/1.1" % n).encode()) for n in (
    "127.0.0.1", "192.168.1.1", "[::1]", "2130706433", "localhost", "a..b.com", "a b.com"))
   and A(b"") is None and A(b"GET / HTTP/1.1") is None and A(b"\xff") is None)
sys.path.insert(0, os.path.join(REPO, "dashboard"))
import sandbox_box as box  # noqa: E402
ck("the Mac knows the same local names and the same form", box.LOCAL_SUFFIX == g.LOCAL_SUFFIX and box._HOST.pattern == g.NAME_RE.pattern)


# ------------------------------------------------- B. the real program, apart
DRIVER = r'''
import asyncio, asyncio.base_events, asyncio.selector_events, importlib.util, json, os, socket, sys
cfg = json.loads(sys.argv[1])
s = importlib.util.spec_from_file_location("gate", cfg["gate"]); g = importlib.util.module_from_spec(s); s.loader.exec_module(g)
g.SOCK, g.GID = cfg["sock"], os.stat(os.path.dirname(cfg["sock"])).st_gid + cfg.get("group_off", 0)
for k, v in cfg.get("set", {}).items():
    assert hasattr(g, k), k
    setattr(g, k, v)
log = open(cfg["log"], "a", buffering=1)
def note(**k): log.write(json.dumps(k) + "\n")
table, asked = cfg["table"], {}
async def getaddrinfo(self, host, port, *, family=0, type=0, proto=0, flags=0):
    note(t="lookup", h=host, family=int(family))
    name = host[:-1] if host.endswith(".") else host
    turns = table.get(name)
    if turns is None:
        raise socket.gaierror(8, "no such name")
    i = asked.get(name, 0); asked[name] = i + 1
    got = turns[min(i, len(turns) - 1)]
    if got == "slow":
        await asyncio.sleep(60)
    got = [a for a in got if (":" in a) == (family == socket.AF_INET6)] if family else got
    if not got:
        raise socket.gaierror(8, "no address of that family")
    return [(family, type, 6, "", (a, port)) for a in got]
asyncio.base_events.BaseEventLoop.getaddrinfo = getaddrinfo
real = asyncio.selector_events.BaseSelectorEventLoop.sock_connect
async def sock_connect(self, sock, address):
    note(t="dial", a=list(address)[:2], family=int(sock.family))
    port = cfg["ports"].get(str(address[1]))
    if port == "never":
        await asyncio.sleep(60)
    return await real(self, sock, ("127.0.0.1", port))
asyncio.selector_events.BaseSelectorEventLoop.sock_connect = sock_connect
asyncio.run(g.main())
'''
DRV = os.path.join(TMP, "driver.py")
with open(DRV, "w") as f:
    f.write(DRIVER)


class Listener:
    """A thread per connection on 127.0.0.1. kind: echo, web, flood, dumb."""

    def __init__(self, kind):
        self.kind, self.heads = kind, []
        self.s = socket.create_server(("127.0.0.1", 0), backlog=128)
        self.port = self.s.getsockname()[1]
        threading.Thread(target=self.run, daemon=True).start()

    def run(self):
        while True:
            try:
                c, _ = self.s.accept()
            except OSError:
                return
            threading.Thread(target=self.one, args=(c,), daemon=True).start()

    def one(self, c):
        try:
            c.settimeout(20)
            if self.kind == "echo":
                while True:
                    b = c.recv(65536)
                    if not b:
                        break
                    c.sendall(b)
            elif self.kind == "flood":
                while True:
                    c.sendall(b"f" * 65536)
            else:
                h = b""
                while b"\r\n\r\n" not in h:
                    b = c.recv(65536)
                    if not b:
                        return
                    h += b
                self.heads.append(h)
                if self.kind == "dumb":
                    c.recv(1)
                    return
                c.sendall(b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\nGOT " + h.split(b"\r\n")[0])
        except OSError:
            pass
        finally:
            c.close()


ECHO, WEB, FLOOD, DUMB = Listener("echo"), Listener("web"), Listener("flood"), Listener("dumb")
RUN = [0]


class Gate:
    def __init__(self, table, deny=(), first=None, ports=None, group_off=0, read=True, **sets):
        RUN[0] += 1
        self.dir = os.path.join(TMP, "g%d" % RUN[0])
        os.mkdir(self.dir)
        self.sock, self.log = os.path.join(self.dir, "s"), os.path.join(self.dir, "log")
        cfg = {"gate": GATE, "sock": self.sock, "log": self.log, "table": table, "set": sets, "group_off": group_off,
               "ports": ports or {"443": ECHO.port, "80": WEB.port}}
        self.p = subprocess.Popen([sys.executable, DRV, json.dumps(cfg)], stdin=subprocess.PIPE,
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.lines, self.raw = [], []
        if read:
            threading.Thread(target=self.read, daemon=True).start()
        self.p.stdin.write(first if first is not None else json.dumps({"deny": list(deny)}).encode() + b"\n")
        self.p.stdin.flush()

    def read(self):
        for ln in self.p.stdout:
            self.raw.append(ln)
            self.lines.append(json.loads(ln))

    def wait(self, want, limit=8.0):
        end = time.time() + limit
        while time.time() < end:
            for d in list(self.lines):
                if all(d.get(k) == v for k, v in want.items()):
                    return d
            time.sleep(0.02)
        return None

    def notes(self, t):
        try:
            with open(self.log) as f:
                return [d for d in map(json.loads, f) if d["t"] == t]
        except OSError:
            return []

    def conn(self, limit=8.0):
        c = socket.socket(socket.AF_UNIX)
        c.settimeout(limit)
        c.connect(self.sock)
        return c

    @staticmethod
    def push(c, body):
        try:
            c.sendall(body)
            c.shutdown(socket.SHUT_WR)
        except OSError:
            pass

    def ask(self, head, body=b"", limit=8.0):
        """Send a request, then (after the first answer) a body; read to the end."""
        c = self.conn(limit)
        try:
            c.sendall(head)
            got = b""
            if body:
                while b"\r\n\r\n" not in got:
                    b = c.recv(65536)
                    if not b:
                        return got
                    got += b
                threading.Thread(target=self.push, args=(c, body), daemon=True).start()
            while True:
                b = c.recv(65536)
                if not b:
                    return got
                got += b
        except socket.timeout:
            return got + b"<TIMEOUT>"
        except OSError as e:
            return got + b"<" + type(e).__name__.encode() + b">"
        finally:
            c.close()

    def end(self, limit=5.0):
        try:
            self.p.stdin.close()
        except OSError:
            pass
        t = time.time()
        try:
            self.p.wait(limit)
        except subprocess.TimeoutExpired:
            self.p.kill()
            self.p.wait()
            return None
        finally:
            self.p.stderr.close()
        return time.time() - t


def tunnel(name, port=443):
    return ("CONNECT %s:%d HTTP/1.1\r\nHost: %s\r\n\r\n" % (name, port, name)).encode()


try:
    print("B. the real program: open, refuse, count")
    table = {"ok.example.net": [["1.1.1.1"]],
             "two.example.net": [["9.9.9.8", "8.8.8.8"]],
             "mix.example.net": [["1.1.1.1", "192.168.1.1"]],
             "mix2.example.net": [["8.8.4.4", "0.250.250.254"]],
             "own.example.net": [["93.184.216.34"]],
             "six.example.net": [["2606:4700:4700::1111"]],
             "sixlo.example.net": [["::1"]],
             "both.example.net": [["1.1.1.1", "::1"]],
             # the name moves between the check and the next use, and back
             "turn.example.net": [["1.1.1.1"], ["127.0.0.1"], ["1.0.0.1"], ["192.168.1.1"]]}
    classes = []
    for kind, addrs in PRIVATE.items():
        for a in addrs:
            n = "p-%s.example.net" % a.replace(".", "-")
            table[n] = [[a]]
            classes.append((kind, n))
    G = Gate(table, deny=["93.184.216.0/24"])
    ck("up", G.wait({"t": "up"}) == {"t": "up"}, G.lines)
    ck("socket mode 0660", oct(os.stat(G.sock).st_mode)[-3:] == "660")
    x = G.ask(tunnel("ok.example.net"), b"z" * 300000)
    ck("a tunnel carries 300,000 bytes both ways", x.startswith(b"HTTP/1.1 200") and x.count(b"z") == 300000, x[:80])
    ck("dialled exactly the checked address", [d["a"] for d in G.notes("dial")] == [["1.1.1.1", 443]], G.notes("dial"))
    ck("looked up once, IPv4 only, with the final dot",
       G.notes("lookup") == [{"t": "lookup", "h": "ok.example.net.", "family": int(socket.AF_INET)}], G.notes("lookup"))
    x = G.ask(b"GET http://ok.example.net/deep/secret?token=abc123 HTTP/1.1\r\nHost: 127.0.0.1:7788\r\nCookie: k=v\r\n\r\n")
    ck("plain http", b"GOT GET /deep/secret?token=abc123" in x, x[:80])
    ck("the Host line is the checked name", b"\r\nHost: ok.example.net\r\n" in WEB.heads[-1] and b"7788" not in WEB.heads[-1])
    n0 = len(G.notes("dial"))
    for kind in PRIVATE:
        got = [(n, G.ask(tunnel(n))) for k, n in classes if k == kind]
        ck("refused over the wire: " + kind, got and all(b" 403 " in x and b"(private)" in x for _, x in got), got)
    for n in ("mix.example.net", "mix2.example.net", "own.example.net"):
        x = G.ask(tunnel(n))
        ck("refused: " + n, b" 403 " in x and b"(private)" in x, x[:80])
        x = G.ask(("GET http://%s/ HTTP/1.1\r\n\r\n" % n).encode())
        ck("refused in plain http: " + n, b" 403 " in x and b"(private)" in x, x[:80])
    ck("nothing was dialled for any of them", len(G.notes("dial")) == n0, G.notes("dial")[n0:])
    for n in ("six.example.net", "sixlo.example.net", "nowhere.example.net"):
        x = G.ask(tunnel(n))
        ck("no IPv4 address: " + n, b" 403 " in x and b"no such site" in x, x[:80])
    ck("still nothing dialled", len(G.notes("dial")) == n0)
    ck("a name with both kinds uses IPv4 only", G.ask(tunnel("both.example.net"), b"q").endswith(b"q")
       and G.notes("dial")[-1]["a"] == ["1.1.1.1", 443] and G.notes("dial")[-1]["family"] == int(socket.AF_INET))
    ck("two public answers: one of them", G.ask(tunnel("two.example.net"), b"q").endswith(b"q")
       and G.notes("dial")[-1]["a"][0] in ("9.9.9.8", "8.8.8.8"))

    said = len(G.lines)
    for raw in (b"GET http://router.local/ HTTP/1.1\r\n\r\n", b"CONNECT nas.lan:443 HTTP/1.1\r\n\r\n", b"GET http://x.internal/ HTTP/1.1\r\n\r\n",
                b"GET http://ok.example.net:443/ HTTP/1.1\r\n\r\n", b"CONNECT 192.168.1.1:443 HTTP/1.1\r\n\r\n"):
        G.ask(raw)
    G.wait({"t": "no", "h": "", "why": "name"})
    ck("a refused local name or port is said with its name, an address is not", [d for d in G.lines[said:] if d["t"] == "no"] == [
        {"t": "no", "h": "router.local", "why": "name"}, {"t": "no", "h": "nas.lan", "why": "name"}, {"t": "no", "h": "x.internal", "why": "name"},
        {"t": "no", "h": "ok.example.net", "why": "port"}, {"t": "no", "h": "", "why": "name"}], G.lines[said:])

    print("C. a name that changes its address")
    n0 = len(G.notes("dial"))
    got = [G.ask(tunnel("turn.example.net"), b"q") for _ in range(4)]
    ck("public, then loopback, then public, then home network",
       [b"200 OK" in x for x in got] == [True, False, True, False], [x[:40] for x in got])
    ck("one lookup for each connection, never a second", len([d for d in G.notes("lookup") if d["h"] == "turn.example.net."]) == 4)
    ck("only the checked addresses were dialled",
       [d["a"][0] for d in G.notes("dial")[n0:]] == ["1.1.1.1", "1.0.0.1"], G.notes("dial")[n0:])

    print("D. tricks over the wire")
    n0, l0 = len(G.notes("dial")), len(G.notes("lookup"))
    for raw in (b"CONNECT 127.0.0.1:443 HTTP/1.1\r\n\r\n", b"CONNECT [::1]:443 HTTP/1.1\r\n\r\n",
                b"CONNECT [::ffff:127.0.0.1]:80 HTTP/1.1\r\n\r\n", b"CONNECT 2130706433:80 HTTP/1.1\r\n\r\n",
                b"CONNECT 0x7f.1:443 HTTP/1.1\r\n\r\n", b"CONNECT host.docker.internal:443 HTTP/1.1\r\n\r\n",
                b"CONNECT localhost:443 HTTP/1.1\r\n\r\n", b"CONNECT ok.example.net:7788 HTTP/1.1\r\n\r\n",
                b"CONNECT ok.example.net:22 HTTP/1.1\r\n\r\n", b"GET http://ok.example.net:8080/ HTTP/1.1\r\n\r\n",
                b"GET http://ok.example.net@127.0.0.1/ HTTP/1.1\r\n\r\n", b"GET http://127.0.0.1#@ok.example.net/ HTTP/1.1\r\n\r\n",
                b"GET http://[::1]/ HTTP/1.1\r\n\r\n", b"GET ftp://ok.example.net/ HTTP/1.1\r\n\r\n",
                b"GET file:///etc/passwd HTTP/1.1\r\n\r\n", b"GET / HTTP/1.1\r\nHost: ok.example.net\r\n\r\n",
                b"CONNECT ok.example.net:443 HTTP/1.1\nHost: x\r\n\r\n", b"CONNECT ok.example.net\x00.evil.net:443 HTTP/1.1\r\n\r\n",
                b"\x05\x01\x00\x00\r\n\r\n", b"\x16\x03\x01\x02\x00\x01\r\n\r\n", b"PRI * HTTP/2.0\r\n\r\n", b"\r\n\r\n",
                b"CONNECT " + b"a" * 300 + b".com:443 HTTP/1.1\r\n\r\n", b"CONNECT ok.example.net:443 HTTP/9\r\n\r\n"):
        x = G.ask(raw)
        ck("refused: %r" % raw[:46], b" 403 " in x, x[:80])
    ck("none of them was looked up or dialled", len(G.notes("dial")) == n0 and len(G.notes("lookup")) == l0,
       (G.notes("dial")[n0:], G.notes("lookup")[l0:]))
    WEB.heads.clear()
    G.ask(b"GET http://ok.example.net/ HTTP/1.1\r\nHost: evil.example.org\r\nHost: 10.0.0.1\r\n\r\n")
    ck("two Host lines become the checked one", WEB.heads[-1].lower().count(b"host:") == 1, WEB.heads[-1])
    x = G.ask(b"A" * 40000)
    ck("a header of 40,000 bytes without an end", b" 403 " in x or b"Error" in x, x[:60])
    x = G.ask(b"GET http://ok.example.net/ HTTP/1.1\r\nA: " + b"b" * 33000 + b"\r\n\r\n")
    ck("a header of 33,000 bytes with an end", b"200 OK" not in x, x[:60])
    x = G.ask(b"GET http://ok.example.net/ HTTP/1.1\r\nA: " + b"b" * 20000 + b"\r\n\r\n")
    ck("a long but allowed header still works", b"GOT GET /" in x, x[:60])
    ck("the gate is still up after all of it", G.ask(tunnel("ok.example.net"), b"q").endswith(b"q") and G.p.poll() is None)

    said = [d for d in G.lines if d["t"] == "site"]
    ck("each allowed name is said once", sorted(d["h"] for d in said) == ["both.example.net", "ok.example.net", "turn.example.net",
                                                                         "two.example.net"], said)
    raw = b"".join(G.raw)
    ck("no path, query, header or address is ever said",
       not any(w in raw for w in (b"secret", b"abc123", b"Cookie", b"1.1.1.1", b"192.168", b"evil.example.org")), raw[-300:])
    ck("every line is one short JSON object", all(len(x) < 4096 and isinstance(json.loads(x), dict) for x in G.raw))
    ck("refusals carry their word", {d["why"] for d in G.lines if d["t"] == "no"} >= {"form", "name", "port", "private", "no such site"})
    time.sleep(2.3)
    use = [d for d in G.lines if d["t"] == "use"][-1:]
    ck("totals are said", bool(use) and use[0]["up"] > 300000 and use[0]["down"] > 300000 and use[0]["no"] > 60, use)

    c = G.conn()
    c.sendall(tunnel("ok.example.net"))
    first = c.recv(4096)
    t = G.end()
    ck("the life line ends the program at once", t is not None and t < 2 and G.p.returncode == 0, t)
    c.settimeout(3)
    try:
        gone = c.recv(10) == b""
    except OSError:
        gone = True
    ck("and the open tunnel with it", first.startswith(b"HTTP/1.1 200") and gone)
    c.close()

    print("E. slow, many, too much, too long")
    G = Gate(table, HEAD_S=1.0, MAX_OPEN=3)
    G.wait({"t": "up"})
    t, c = time.time(), G.conn()
    for b in b"CONNECT ok.ex":
        try:
            c.sendall(bytes([b]))
        except OSError:
            break
        time.sleep(0.15)
    try:
        x = c.recv(4096)
    except OSError:
        x = b""
    ck("one byte at a time is cut off after the limit", b" 403 " in x and time.time() - t < 4, (x[:40], time.time() - t))
    c.close()
    hold = [G.conn() for _ in range(3)]
    for c in hold:
        c.sendall(b"CONNECT ")
    time.sleep(0.2)
    ck("one more than the limit at the same time", b"(busy)" in G.ask(tunnel("ok.example.net")))
    time.sleep(1.4)
    ck("free again after them", G.ask(tunnel("ok.example.net"), b"q").endswith(b"q"))
    for c in hold:
        c.close()
    G.end()

    G = Gate(table)
    G.wait({"t": "up"})
    G.conn().close()                      # start.py looks whether the relay listens: nothing was asked
    c = G.conn()
    c.sendall(b"CONN")
    c.close()
    time.sleep(2.5)
    use = [d for d in G.lines if d["t"] == "use"][-1:]
    ck("a connection without a word is no refusal, a broken one is", [d["why"] for d in G.lines if d["t"] == "no"] == ["form"]
       and use and use[0]["no"] == 1, G.lines)
    G.end()

    G = Gate(table, MAX_NEW=4)
    G.wait({"t": "up"})
    got = [G.ask(tunnel("ok.example.net"), b"q") for _ in range(6)]
    ck("connections per session", [b"200 OK" in x for x in got] == [True] * 4 + [False] * 2 and b"(busy)" in got[5])
    G.end()

    G = Gate({"ok.example.net": [["1.1.1.1"]], "lame.example.net": ["slow"]}, CONNECT_S=0.7,
             ports={"443": "never", "80": 1})
    G.wait({"t": "up"})
    t = time.time()
    a, b_, c_ = (G.ask(tunnel("lame.example.net")), G.ask(tunnel("ok.example.net")), G.ask(b"GET http://ok.example.net/ HTTP/1.1\r\n\r\n"))
    ck("a lookup that never ends", b"no such site" in a, a[:60])
    ck("a server that never answers, and one that refuses", b"no answer" in b_ and b"no answer" in c_, (b_[:60], c_[:60]))
    ck("inside the time limit, and no site is said", time.time() - t < 4 and not [d for d in G.lines if d["t"] == "site"])
    G.end()

    G = Gate(table, IDLE_S=1)
    G.wait({"t": "up"})
    c = G.conn()
    c.sendall(tunnel("ok.example.net"))
    c.recv(4096)
    t = time.time()
    try:
        x = c.recv(10)
    except OSError:
        x = b""
    ck("a silent tunnel is closed", x == b"" and time.time() - t < 6, (x, time.time() - t))
    c.close()
    G.end()

    for label, sets, ports, req, body in (
            ("up", {"MAX_UP": 100000}, None, tunnel("ok.example.net"), b"y" * 3000000),
            ("up, by headers alone", {"MAX_UP": 500}, {"443": ECHO.port, "80": DUMB.port},
             b"GET http://ok.example.net/ HTTP/1.1\r\nA: " + b"b" * 600 + b"\r\n\r\n", b""),
            ("down", {"MAX_DOWN": 1000000}, {"443": FLOOD.port, "80": WEB.port}, tunnel("ok.example.net"), b"")):
        G = Gate(table, ports=ports, **sets)
        G.wait({"t": "up"})
        G.ask(req, body, 5)
        ck("too many bytes %s: ends with the word data" % label, G.wait({"t": "end"}, 6) == {"t": "end", "why": "data"}, G.lines[-3:])
        try:
            rc = G.p.wait(3)
        except subprocess.TimeoutExpired:
            rc = None
        ck("and the program is gone (%s)" % label, rc == 0, rc)
        G.end()

    G = Gate(table, HARD_S=2)
    t = time.time()
    ck("ends by itself after its time", G.wait({"t": "end"}, 7) == {"t": "end", "why": "time"} and time.time() - t < 7, G.lines)
    G.end()

    G = Gate({"n%d.example.net" % i: [["1.1.1.1"]] for i in range(6)}, MAX_SITES=4)
    G.wait({"t": "up"})
    got = [G.ask(tunnel("n%d.example.net" % i), b"q") for i in range(5)]
    ck("one site too many is refused and ends it", b"(sites)" in got[4] and G.wait({"t": "end"}, 5) == {"t": "end", "why": "sites"},
       (got[4][:60], G.lines[-2:]))
    G.end()

    print("F. start and end")
    G = Gate(table, group_off=1)
    ck("wrong socket group: ends with setup, never up", G.wait({"t": "end"}) == {"t": "end", "why": "setup"} and not G.wait({"t": "up"}, 0.2))
    try:
        rc = G.p.wait(5)
    except subprocess.TimeoutExpired:
        rc = None
    ck("with exit code 1", rc == 1, rc)
    G.end()
    for label, first in (("no settings at all", b""), ("settings that are not JSON", b"hello\n"), ("a wrong network", b'{"deny":["x"]}\n')):
        G = Gate(table, first=first)
        t = G.end(8)
        ck("%s: never up" % label, t is not None and G.p.returncode != 0 and not G.lines, (t, G.p.returncode, G.lines))
    G = Gate(table, read=False)
    ck("up, read by hand", json.loads(G.p.stdout.readline()) == {"t": "up"})
    G.p.stdout.close()
    G.ask(tunnel("ok.example.net"), b"q")
    try:
        rc = G.p.wait(5)
    except subprocess.TimeoutExpired:
        rc = None
    ck("ends when nobody reads its lines", rc == 0, rc)
    G.end()

    print("G. a flood of refused names")
    import asyncio
    said = []
    g.say = lambda **k: said.append(k)

    async def lists():
        gate = g.Gate()
        for i in range(3000):
            gate.tell_no("n%d.example.net" % i, "private")
        ck("refusals are capped in lines and all counted", len(said) == 1000 and gate.no_all == 3000)
        ck("an allowed name is still said after them", gate.site("real.example.net") and {"t": "site", "h": "real.example.net"} in said)
        n = len(said)
        gate.tell_no("n1.example.net", "private")
        ck("no line past the cap", len(said) == n and gate.no_all == 3001)
        said.clear()
        gate = g.Gate()
        gate.tell_no("a.example.net", "private")
        gate.tell_no("a.example.net", "private")
        ck("the same refusal once in 5 seconds", len(said) == 1)
        gate.nos[("a.example.net", "private")] -= 6
        gate.tell_no("a.example.net", "private")
        ck("and again later", len(said) == 2)
        for i in range(400):
            gate.site("s%d.example.net" % i)
        ck("400 names pass, a known one still does", not gate.full.is_set() and gate.site("s7.example.net"))
        ck("name 401 ends it", gate.site("x.example.net") is False and gate.full.is_set() and gate.why == "sites")
        await asyncio.wait_for(gate.tick(), 5)
        ck("with the word sites", said[-1] == {"t": "end", "why": "sites"}, said[-1])
    asyncio.run(lists())

    print("H. the relay in front of it")
    s = socket.create_server(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    G = Gate(table)
    G.wait({"t": "up"})
    drv = os.path.join(TMP, "relay_driver.py")
    with open(drv, "w") as f:
        f.write("import asyncio, importlib.util, sys\ns = importlib.util.spec_from_file_location('relay', sys.argv[1])\n"
                "m = importlib.util.module_from_spec(s); s.loader.exec_module(m)\nassert m.HOST == '127.0.0.1' and m.PORT == 3128\n"
                "m.GATE, m.PORT, m.MAX_OPEN = sys.argv[2], int(sys.argv[3]), 3\nasyncio.run(m.main())\n")
    R = subprocess.Popen([sys.executable, drv, RELAY, G.sock, str(port)], stderr=subprocess.PIPE)
    try:
        def tcp():
            for _ in range(100):
                try:
                    c = socket.create_connection(("127.0.0.1", port), timeout=5)
                    return c
                except OSError:
                    time.sleep(0.05)
            raise OSError("relay not up")
        c = tcp()
        c.sendall(tunnel("ok.example.net"))
        ck("a tunnel through the relay", c.recv(4096).startswith(b"HTTP/1.1 200"))
        c.sendall(b"hello")
        ck("carries bytes both ways", c.recv(100) == b"hello")
        c.shutdown(socket.SHUT_WR)
        ck("and passes the end on", c.recv(100) == b"")
        c.close()
        c = tcp()
        c.sendall(b"GET http://127.0.0.1:7788/ HTTP/1.1\r\n\r\n")
        x = b""
        while b := c.recv(4096):
            x += b
        ck("the gate's refusal comes back through it", b" 403 " in x, x[:60])
        c.close()
        hold = [tcp() for _ in range(3)]
        time.sleep(0.3)
        c = tcp()
        c.settimeout(3)
        try:
            x = c.recv(10)
        except OSError:
            x = b""
        ck("not more than its limit at the same time", x == b"")
        for h in hold + [c]:
            h.close()
        G.end()
        c = tcp()
        c.settimeout(3)
        try:
            x = c.recv(10)
        except OSError:
            x = b""
        ck("no gate: closed, and the relay lives on", x == b"" and R.poll() is None)
        c.close()
    finally:
        R.kill()
        R.wait()
        R.stderr.close()
finally:
    shutil.rmtree(TMP, ignore_errors=True)

print("TESTS %d passed %d failed" % (OK, BAD))
sys.exit(1 if BAD else 0)
