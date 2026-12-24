#!/usr/bin/python3 -I
"""gate.py: the sandbox computer's only way out. Runs in hermes-sbx-gate.

Listens on one unix socket. Speaks two things: CONNECT name:443|80, and plain
http requests with a full address. Resolves the name itself (IPv4 only),
refuses every address that is not public, and connects to exactly the address
it checked. stdin is the life line: the first line is the settings, end of file
means the dashboard is gone and the gate ends. stdout is one JSON object per
line, host names only, never a full address."""
import asyncio
import ipaddress
import json
import os
import re
import socket
import sys
import time

SOCK = "/s/gate.sock"
HARD_S = 1320          # ends by itself after 22 minutes, whatever happens
IDLE_S = 120           # a connection with no byte either way
HEAD_MAX = 32768
HEAD_S = 15
CONNECT_S = 15
MAX_OPEN = 64          # at the same time
MAX_NEW = 6000         # per session
MAX_DOWN = 1 << 30     # 1 GB per session
MAX_UP = 64 << 20      # 64 MB per session
MAX_SITES = 400        # different names allowed per session; one more ends it
MAX_NO = 1000          # refusal lines per session; the rest is only counted
NO_AGAIN_S = 5         # the same refusal is said again after this long
GID = 10001            # the sandbox's group: only it may connect
PORTS = (80, 443)

DENY = [ipaddress.ip_network(n) for n in (
    "0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 "
    "192.0.0.0/24 192.0.2.0/24 192.31.196.0/24 192.52.193.0/24 192.88.99.0/24 "
    "192.168.0.0/16 192.175.48.0/24 198.18.0.0/15 198.51.100.0/24 203.0.113.0/24 "
    "224.0.0.0/4 240.0.0.0/4").split()]
NAME_RE = re.compile(r"(?=.{4,253}\Z)(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?\.)+"
                     r"[a-z](?:[a-z0-9-]{0,61}[a-z0-9])\Z")
LOCAL_SUFFIX = (".local", ".localhost", ".internal", ".intranet", ".lan", ".home",
                ".arpa", ".corp", ".private", ".test", ".invalid", ".example", ".onion")
CONNECT_RE = re.compile(r"CONNECT ([^\s:/@\[\]]+):(\d{1,5}) HTTP/1\.[01]\Z")
PLAIN_RE = re.compile(r"([A-Z]{3,10}) http://([^\s/:@\[\]?#]+)(?::(\d{1,5}))?([/?][^\s#]*)? HTTP/1\.[01]\Z")


def say(**kw):
    try:
        sys.stdout.write(json.dumps(kw, separators=(",", ":")) + "\n")
        sys.stdout.flush()
    except (OSError, ValueError):
        os._exit(0)                       # nobody listens any more


def public(text, extra=()):
    """True only for a public IPv4 address in plain dotted form."""
    try:
        a = ipaddress.IPv4Address(text)
    except ValueError:
        return False
    if not a.is_global or a.is_multicast or a.is_reserved:
        return False
    return not any(a in n for n in DENY) and not any(a in n for n in extra)


def clean_name(raw):
    """A lower-case DNS name with a dot, or None. No addresses, no local names."""
    n = raw.lower().rstrip(".")
    if not NAME_RE.match(n) or n.endswith(LOCAL_SUFFIX):
        return None
    return n


def asked(head):
    """The name a refused request asked for, when it has the form of a host
    name (a local one too), else None: the owner and the model read which."""
    line = head.split(b"\r\n", 1)[0].decode("ascii", "replace")
    c = CONNECT_RE.match(line)
    m = c or PLAIN_RE.match(line)
    n = m.group(1 if c else 2).lower().rstrip(".") if m else ""
    return n if NAME_RE.match(n) else None


def extra_networks(line):
    """The Mac's own networks, sent by the dashboard. Bad input -> ValueError."""
    d = json.loads(line)
    nets = d["deny"]
    if not isinstance(nets, list) or len(nets) > 64:
        raise ValueError("deny")
    return [ipaddress.IPv4Network(str(n), strict=False) for n in nets]


def parse_head(head):
    """(name, port, bytes to forward or None for CONNECT) or a refusal word."""
    try:
        lines = head.decode("ascii").split("\r\n")
    except UnicodeDecodeError:
        return "form"
    if any("\n" in x or "\r" in x or "\0" in x for x in lines):
        return "form"
    m = CONNECT_RE.match(lines[0])
    if m:
        name, port, out = clean_name(m.group(1)), int(m.group(2)), None
    else:
        m = PLAIN_RE.match(lines[0])
        if not m:
            return "form"
        name, port = clean_name(m.group(2)), int(m.group(3) or 80)
        path = m.group(4) or "/"
        if path[0] == "?":
            path = "/" + path
        keep = []
        for h in lines[1:]:
            k = h.split(":", 1)[0].strip().lower()
            if not h or k in ("host", "connection", "keep-alive") or k.startswith("proxy-"):
                continue
            if h[0] in " \t" or ":" not in h:
                return "form"
            keep.append(h)
        host = (name or "") + ("" if port == 80 else ":%d" % port)
        out = ("\r\n".join(["%s %s HTTP/1.1" % (m.group(1), path), "Host: " + host]
                           + keep + ["Connection: close", "", ""])).encode("ascii")
    if name is None:
        return "name"
    if port not in PORTS or (out is not None and port != 80):
        return "port"
    return name, port, out


async def resolve(name, port):
    # the final dot keeps the resolver away from search domains
    loop = asyncio.get_running_loop()
    got = await loop.getaddrinfo(name + ".", port, family=socket.AF_INET,
                                 type=socket.SOCK_STREAM)
    return sorted({g[4][0] for g in got})


class Gate:
    def __init__(self, extra=()):
        self.extra = list(extra)
        self.open = {}
        self.new = self.up = self.down = 0
        self.sites = set()                # allowed names, each said once
        self.nos, self.no_lines, self.no_all = {}, 0, 0      # refusals, apart
        self.t0m, self.t0w = time.monotonic(), time.time()
        self.said = (0, 0, 0)
        self.full = asyncio.Event()
        self.why = "time"

    def stop(self, why):
        if not self.full.is_set():
            self.why = why
            self.full.set()

    def site(self, name):
        """True: this name may be opened. Said once. A page that asks for
        refused names cannot use this list up: they are counted elsewhere."""
        if name in self.sites:
            return True
        if len(self.sites) >= MAX_SITES:
            self.stop("sites")
            return False
        self.sites.add(name)
        say(t="site", h=name)
        return True

    def tell_no(self, name, why):
        self.no_all += 1
        key, now = (name, why), time.monotonic()
        if self.no_lines >= MAX_NO or now - self.nos.get(key, -NO_AGAIN_S) < NO_AGAIN_S:
            return
        if len(self.nos) >= 400:
            self.nos.pop(next(iter(self.nos)))
        self.nos[key] = now
        self.no_lines += 1
        say(t="no", h=name or "", why=why)

    async def refuse(self, w, why, name=None):
        self.tell_no(name, why)
        try:
            w.write(("HTTP/1.1 403 Blocked\r\nContent-Type: text/plain\r\nConnection: close"
                     "\r\n\r\nThe sandbox computer may not open this (%s).\n" % why).encode())
            await asyncio.wait_for(w.drain(), 5)
        except (OSError, asyncio.TimeoutError):
            pass

    async def pump(self, me, r, w, way):
        while True:
            data = await r.read(65536)
            if not data:
                break
            me["last"] = time.monotonic()
            setattr(self, way, getattr(self, way) + len(data))
            if self.up > MAX_UP or self.down > MAX_DOWN:
                self.stop("data")
                return
            w.write(data)
            await w.drain()
        if w.can_write_eof():
            w.write_eof()

    async def serve(self, r, w):
        uw, me, tasks = None, {"last": time.monotonic(), "w": w}, []
        try:
            if len(self.open) >= MAX_OPEN or self.new >= MAX_NEW:
                return await self.refuse(w, "busy")
            self.new += 1
            self.open[id(me)] = me
            try:
                head = await asyncio.wait_for(r.readuntil(b"\r\n\r\n"), HEAD_S)
            except (asyncio.IncompleteReadError, asyncio.LimitOverrunError, asyncio.TimeoutError) as e:
                if getattr(e, "partial", None) == b"":
                    return                # it asked for nothing (start.py's look at the relay): no refusal
                return await self.refuse(w, "form")
            got = parse_head(head[:-4])
            if isinstance(got, str):
                return await self.refuse(w, got, asked(head) if got in ("name", "port") else None)
            name, port, out = got
            try:
                addrs = await asyncio.wait_for(resolve(name, port), CONNECT_S)
            except (OSError, UnicodeError, asyncio.TimeoutError):
                addrs = []
            if not addrs:
                return await self.refuse(w, "no such site", name)
            # one private answer among public ones refuses the name
            if not all(public(a, self.extra) for a in addrs):
                return await self.refuse(w, "private", name)
            try:
                ur, uw = await asyncio.wait_for(
                    asyncio.open_connection(addrs[0], port, family=socket.AF_INET), CONNECT_S)
            except (OSError, asyncio.TimeoutError):
                return await self.refuse(w, "no answer", name)
            me["uw"] = uw
            if not self.site(name):
                return await self.refuse(w, "sites", name)
            if out is None:
                w.write(b"HTTP/1.1 200 OK\r\n\r\n")
                await w.drain()
            else:
                self.up += len(out)
                if self.up > MAX_UP:      # a request without a body counts too
                    self.stop("data")
                    return
                uw.write(out)
                await uw.drain()
            tasks = [asyncio.create_task(self.pump(me, r, uw, "up")),
                     asyncio.create_task(self.pump(me, ur, w, "down"))]
            await asyncio.wait(tasks, return_when=asyncio.ALL_COMPLETED if out is None
                               else asyncio.FIRST_COMPLETED)
            if out is not None and not tasks[1].done():   # plain http: the answer decides
                await asyncio.wait([tasks[1]])
        except (OSError, asyncio.CancelledError):
            pass
        finally:
            self.open.pop(id(me), None)
            for t in tasks:
                t.cancel()
            for t in tasks:
                try:
                    await t
                except (Exception, asyncio.CancelledError):
                    pass
            for x in (uw, w):
                if x is not None:
                    try:
                        x.close()
                    except OSError:
                        pass

    def over(self):
        return max(time.monotonic() - self.t0m, time.time() - self.t0w) >= HARD_S

    async def tick(self):
        while not self.over() and not self.full.is_set():
            await asyncio.sleep(2)
            now = time.monotonic()
            for me in list(self.open.values()):
                if now - me["last"] > IDLE_S:
                    for x in (me["w"], me.get("uw")):
                        if x is not None:
                            x.transport.abort()
            if (self.up, self.down, self.no_all) != self.said:
                self.said = (self.up, self.down, self.no_all)
                say(t="use", up=self.up, down=self.down, no=self.no_all)
        say(t="end", why=self.why)


async def life_line(reader):
    while await reader.read(4096):
        pass


async def main():
    loop = asyncio.get_running_loop()
    stdin = asyncio.StreamReader()
    await loop.connect_read_pipe(lambda: asyncio.StreamReaderProtocol(stdin), sys.stdin)
    line = await asyncio.wait_for(stdin.readline(), 20)
    gate = Gate(extra_networks(line))
    try:
        os.unlink(SOCK)
    except OSError:
        pass
    os.umask(0o117)                       # socket 0660: the sandbox's group only
    server = await asyncio.start_unix_server(gate.serve, SOCK, limit=HEAD_MAX, backlog=128)
    st = os.stat(SOCK)
    if st.st_gid != GID or st.st_mode & 0o777 != 0o660:
        say(t="end", why="setup")         # the image is not built as it must be
        os._exit(1)
    say(t="up")
    await asyncio.wait([asyncio.create_task(life_line(stdin)), asyncio.create_task(gate.tick())],
                       return_when=asyncio.FIRST_COMPLETED)
    server.close()
    os._exit(0)


if __name__ == "__main__":
    asyncio.run(main())
