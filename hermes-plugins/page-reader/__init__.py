"""page-reader: web_extract without a paid service.

Hermes 0.18 reads pages through a provider. With `web.backend: ddgs` (search
only) it has none, and every web_extract call fails. This plugin registers one
called "page-reader": it fetches the page straight from this Mac and turns it
into text (page_text.py). Python's standard library only; certifi is used for
the TLS roots when it is there.

WHAT KEEPS IT OFF THIS MAC AND ITS NETWORK. The address comes from a model that
has read other people's pages, so every hop, the first address and each
redirect, goes through all of this:
  1. http or https, port 80 or 443, no user:password@, a real public-looking
     name. A bare number (127.0.0.1, 2130706433, 0x7f.1, [::1]) is no name.
  2. Hermes' website policy (tools/website_policy.py), when it is there.
  3. The name is looked up ONCE, and every address it gives must be public by
     the rules below AND by Hermes' own (tools/url_safety.py).
  4. The connection goes to the address that was checked, not to the name, so a
     name that answers differently the second time changes nothing. The name is
     still what the certificate must be for.
  5. An address of this Mac itself is refused too, and so is one in its own IPv4
     networks, in those behind its VPN, and in its IPv6 network: a company's or a
     university's inside addresses can be public ones.
A page that only sends its reader on (a <meta> refresh) is a hop like any other.
The text is taken out of the page by a program of its own, never inside Hermes:
see "the reader, in a program of its own" below.
No proxy is used (a proxy would look the name up again, on its own), no cookie,
no credential and no referrer is sent, and nothing is kept between two pages.

Rules 1 and 3 are a COPY of the sandbox's gate (tools/sandbox/app/gate.py:
DENY, NAME_RE, LOCAL_SUFFIX). Change both or neither: t_page_reader.py compares
them. _INET, _ROUTE, tunnel_networks() and mac_networks() are the same kind of
copy, of dashboard/sandbox_box.py. The provider's `net` argument is how the tests put servers of their own
behind public addresses; nothing in a config, an environment variable or a page
reaches it.
"""
import atexit
import contextlib
import ctypes
import http.client
import importlib.util
import io
import ipaddress
import json
import logging
import os
import re
import selectors
import signal
import socket
import ssl
import subprocess
import sys
import threading
import time
import urllib.parse
import zlib

try:
    from . import page_text
except ImportError:                             # loaded as a plain file
    _spec = importlib.util.spec_from_file_location(
        "page_reader_text", os.path.join(os.path.dirname(os.path.abspath(__file__)), "page_text.py"))
    page_text = importlib.util.module_from_spec(_spec)
    _spec.loader.exec_module(page_text)

try:
    from agent.web_search_provider import WebSearchProvider as _Base
except Exception:                               # the class is only a set of defaults
    _Base = object

logger = logging.getLogger(__name__)

NAME = "page-reader"
AGENT = "page-reader/1.0"

PAGE_S = 20.0                   # a page, from the look-up to the last byte
PAGES_MAX = 5
AT_ONCE = 4
HOPS_MAX = 5
HEAD_MAX = 64 * 1024
BODY_MAX = 5 * 1000 * 1000      # after unpacking
MEMBERS_MAX = 1000
URL_MAX = 4000
TRIES_MAX = 4                   # addresses of one name
TRY_S = 6.0
READ_S = 10.0                   # of PAGE_S, for taking the text out of the page
MEMORY_MAX = 600 * 1000 * 1000  # of the program that does it
MEMORY_LOOK_S = .05
ANSWER_MAX = 5 * 1000 * 1000    # bytes of its answer: TEXT_MAX characters as UTF-8, and the JSON around them

PORTS = (80, 443)

# --- a copy of tools/sandbox/app/gate.py (see the note above) ---------------
DENY = [ipaddress.ip_network(n) for n in (
    "0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 "
    "192.0.0.0/24 192.0.2.0/24 192.31.196.0/24 192.52.193.0/24 192.88.99.0/24 "
    "192.168.0.0/16 192.175.48.0/24 198.18.0.0/15 198.51.100.0/24 203.0.113.0/24 "
    "224.0.0.0/4 240.0.0.0/4").split()]
NAME_RE = re.compile(r"(?=.{4,253}\Z)(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?\.)+"
                     r"[a-z](?:[a-z0-9-]{0,61}[a-z0-9])\Z")
LOCAL_SUFFIX = (".local", ".localhost", ".internal", ".intranet", ".lan", ".home", ".arpa",
                ".corp", ".private", ".test", ".invalid", ".example", ".onion")
# --- end of the copy --------------------------------------------------------

# IPv6: only the part of the space that is given out to the public, without the
# ranges in it that carry an IPv4 address inside (6to4, Teredo) or are reserved.
PUBLIC6 = ipaddress.ip_network("2000::/3")
DENY6 = [ipaddress.ip_network(n) for n in (
    "2001::/23 2001:db8::/32 2002::/16 2620:4f:8000::/48 3ffe::/16 3fff::/20").split()]

SAY_SCHEME = "Blocked: the page reader opens http and https addresses only"
SAY_ADDRESS = "Blocked: this is not an address the page reader can open. Check it for typing mistakes"
SAY_LOGIN_IN_URL = ("Blocked: the address carries a user name or password. Ask for the page "
                    "without it")
SAY_PORT = "Blocked: the page reader opens the usual web ports only (80 and 443)"
SAY_NAME = ("Blocked: the page reader opens public websites by their name only, not a bare "
            "number and not a name of a local network")
SAY_PRIVATE = ("Blocked: this address leads to this Mac or a private network, and the page "
               "reader opens public websites only")
SAY_POLICY = "Blocked: the website rules in Hermes' settings do not allow this site"
SAY_NO_NAME = ("No website was found under this name. Check the spelling, or search for the "
               "page")
SAY_NO_ANSWER = ("This website could not be reached. Try again later, or look for another "
                 "source")
SAY_LATE = ("This website took longer than %d seconds. Try again later, or look for another "
            "source" % PAGE_S)
SAY_CERT = ("This website could not prove that it is the right one (its certificate did not "
            "pass), so the page was not opened. Look for another source")
SAY_TLS = ("No secure connection to this website was possible. Look for another source")
SAY_BROKEN = ("This website's answer could not be read. Try again later, or look for another "
              "source")
SAY_CUT_OFF = "The page broke off while it was loading. Try again, or look for another source"
SAY_BIG = ("This page is larger than %d MB, more than the page reader takes. Look for a "
           "shorter page about it" % (BODY_MAX // 1000000))
SAY_PACKED = ("This website sent the page packed in a way the page reader does not open. "
              "Look for another source")
SAY_ROUND = ("This website sends the reader in circles, which often means that it wants a "
             "browser. Look for another source")
SAY_HOPS = "This address was passed on more than %d times. Look for another source" % HOPS_MAX
SAY_SENT_AWAY = ("This website sent the page reader to its sign-in or cookie page, and the page reader "
                 "has neither an account nor cookies. The page may still open in a browser: ask the "
                 "user to open it, or look for another source")
SAY_SLOW = "This page took too long to read. Look for another source"
SAY_HEAVY = "This page takes too much memory to read. Look for another source"
SAY_UNREAD = "This page could not be read, because of the way it is built. Look for another source"
SAY_NO_START = ("The page reader could not start its reading program on this Mac, so it reads no page "
                "right now. Tell the user")
SAY_ENDED = ("The program that takes the text out of a page ended with an error on this Mac. That is a "
             "fault of the page reader, not of the page. Try one other page; if that fails too, tell the user")
SAY_MORE = "Only %d pages can be read in one call. Ask for this one in the next call" % PAGES_MAX

_STATUS = {
    204: "The website says that there is nothing on this page (204). Look for another source",
    205: "The website says that there is nothing on this page (205). Look for another source",
    400: "The website did not accept this address (400). Check it, or search for the page",
    401: ("This website did not let the page reader in (401): it wants a sign-in or a browser. "
          "Look for an open source, or ask the user for the text"),
    402: "This page has to be paid for. Look for an open source",
    403: ("This website refused the page reader (403). Look for another source, or ask the "
          "user to open the page"),
    404: "There is no page at this address (404). Check it, or search for the page",
    410: "This page was taken down (410). Search for a newer one",
    429: ("This website gets too many requests right now (429). Try again in a few minutes, "
          "or look for another source"),
    451: "This page is withheld for legal reasons (451). Look for another source",
}


class Refused(Exception):
    """One plain sentence for the model; `policy` when a website rule said no."""

    def __init__(self, say, policy=None):
        super().__init__(say)
        self.policy = policy


# ---------------------------------------------------------------------------
# what may be opened
# ---------------------------------------------------------------------------
_told = set()


def _tell_once(key, text):
    if key not in _told:
        _told.add(key)
        logger.warning("page-reader: %s", text)


def _hermes_safety():
    try:
        from tools import url_safety
        return url_safety
    except Exception:
        return None


def public(ip):
    """Is `ip` (text) an address on the open internet? Our rules and Hermes'
    must both say so. A rule of Hermes' that fails counts as a no."""
    try:
        if "%" in ip:
            return False
        a = ipaddress.ip_address(ip)
    except ValueError:
        return False
    if a.is_multicast or a.is_reserved or not a.is_global:
        return False
    if a.version == 4:
        if any(a in n for n in DENY):
            return False
    elif a not in PUBLIC6 or any(a in n for n in DENY6):
        return False
    us = _hermes_safety()
    if us is None:
        return True
    try:
        check = getattr(us, "_is_blocked_ip", None)
        if check is None:
            _tell_once("ip", "Hermes' own address check was not found; only this plugin's applies")
        elif check(a):
            return False
        return (a not in getattr(us, "_ALWAYS_BLOCKED_IPS", ())
                and not any(a in n for n in getattr(us, "_ALWAYS_BLOCKED_NETWORKS", ())
                            if n.version == a.version))
    except Exception:
        return False


def clean_name(host):
    """The host as a plain public name, or Refused."""
    host = host or ""
    if not host.isascii():
        # These read differently in the two standards for such names, so a
        # browser and this reader could mean two different sites.
        if re.search("[\u00df\u03c2\u200c\u200d]", host):
            raise Refused(SAY_ADDRESS)
        try:
            host = host.encode("idna").decode("ascii")
        except (UnicodeError, ValueError):
            raise Refused(SAY_ADDRESS)
    host = host.lower().rstrip(".")
    if not NAME_RE.match(host) or host.endswith(LOCAL_SUFFIX):
        raise Refused(SAY_NAME)
    try:
        if host in getattr(_hermes_safety(), "_BLOCKED_HOSTNAMES", ()):
            raise Refused(SAY_NAME)
    except TypeError:
        raise Refused(SAY_NAME)
    return host


def split_url(url):
    """(scheme, name, port, path with query, the address written plainly)."""
    if not isinstance(url, str) or not url.strip():
        raise Refused(SAY_ADDRESS)
    url = url.strip()
    if len(url) > URL_MAX or re.search("[\x00-\x1f\x7f-\x9f]", url) or page_text.one_line(url) != url:
        raise Refused(SAY_ADDRESS)
    try:
        p = urllib.parse.urlsplit(url)
        port = p.port
        host = p.hostname
    except ValueError:
        raise Refused(SAY_ADDRESS)
    if p.scheme not in ("http", "https"):
        raise Refused(SAY_SCHEME)
    if "@" in p.netloc:
        raise Refused(SAY_LOGIN_IN_URL)
    if "\\" in p.netloc or "%" in p.netloc or " " in p.netloc:
        raise Refused(SAY_ADDRESS)
    usual = 443 if p.scheme == "https" else 80
    port = usual if port is None else port
    if port not in PORTS:
        raise Refused(SAY_PORT)
    name = clean_name(host)
    try:
        path = urllib.parse.quote(p.path or "/", safe="/%:@!$&'()*+,;=~-._[]")
        if p.query:
            path += "?" + urllib.parse.quote(p.query, safe="/%:@!$&'()*+,;=~-._[]?|{}^`")
    except UnicodeError:
        raise Refused(SAY_ADDRESS)
    host = name if port == usual else "%s:%d" % (name, port)
    return p.scheme, name, port, path, "%s://%s%s" % (p.scheme, host, path)


def check_policy(url):
    try:
        from tools.website_policy import check_website_access
    except Exception:
        return
    try:
        hit = check_website_access(url)
    except Exception:
        raise Refused(SAY_POLICY)
    if hit:
        hit = hit if isinstance(hit, dict) else {}
        raise Refused(SAY_POLICY, {k: str(hit.get(k, "")) for k in ("host", "rule", "source")})


# ---------------------------------------------------------------------------
# the connection
# ---------------------------------------------------------------------------
def _resolve(name, port):
    """Every address of the name. The dot at the end keeps the Mac's search
    domains out of it."""
    return [x[4][0] for x in socket.getaddrinfo(name + ".", port, type=socket.SOCK_STREAM)]


def _own_side(ip, port):
    """The address this Mac would use to talk to `ip`. Nothing is sent: a
    datagram socket only picks its route."""
    s = socket.socket(socket.AF_INET6 if ":" in ip else socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect((ip, port))
        return s.getsockname()[0]
    finally:
        s.close()


# --- a copy of dashboard/sandbox_box.py (see the note above) -----------------
_INET = re.compile(r"^\s*inet (\d+\.\d+\.\d+\.\d+)(?: --> \d+\.\d+\.\d+\.\d+)? netmask 0x([0-9a-fA-F]{8})\b", re.M)
_ROUTE = re.compile(r"^(\d+(?:\.\d+){0,3})(?:/(\d{1,2}))?\s+\S+\s+\S+\s+((?:utun|ipsec|ppp|tun|tap)\d+)\b", re.M)


def tunnel_networks(netstat_text):
    """The public IPv4 networks behind a VPN. A tunnel that carries the whole
    web tells no network apart from the web and is left out."""
    behind = {}
    for dest, bits, dev in _ROUTE.findall(netstat_text):
        n = dest.count(".") + 1             # netstat writes 9.20 for 9.20.0.0/16
        try:
            net = ipaddress.IPv4Network("%s/%s" % (dest + ".0" * (4 - n), bits or 8 * n), strict=False)
        except ValueError:
            continue
        if str(net) not in ("0.0.0.0/1", "128.0.0.0/1"):
            behind.setdefault(dev, []).append(net)
    return [x for nets in behind.values() if all(x.prefixlen >= 8 for x in nets) for x in nets if x.is_global]


def mac_networks(ifconfig_text, netstat_text=""):
    """Every IPv4 network this Mac is part of, and those behind its VPN."""
    out = tunnel_networks(netstat_text)
    for a, m in _INET.findall(ifconfig_text):
        bits = min(32, max(8, bin(int(m, 16)).count("1")))
        out.append(ipaddress.IPv4Network("%s/%d" % (a, bits), strict=False))
    return sorted(map(str, ipaddress.collapse_addresses(out)))
# --- end of the copy --------------------------------------------------------


def _networks():
    """mac_networks() of this Mac as it is now. When the two programs do not
    answer, only the rule about this Mac's own address is left."""
    try:
        text = [subprocess.run(argv, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                               stderr=subprocess.DEVNULL, timeout=3, check=True).stdout.decode("utf-8", "replace")
                for argv in (["/sbin/ifconfig"], ["/usr/sbin/netstat", "-rn", "-f", "inet"])]
        return mac_networks(*text)
    except (OSError, ValueError, subprocess.SubprocessError):
        _tell_once("nets", "this Mac's own networks could not be read; only its own address is refused")
        return []


def _connect(ip, port, timeout):
    s = socket.socket(socket.AF_INET6 if ":" in ip else socket.AF_INET, socket.SOCK_STREAM)
    try:
        s.settimeout(timeout)
        s.connect((ip, port))
        return s
    except BaseException:
        s.close()
        raise


def _tls():
    """Certificates are always checked. The roots are Python's own plus
    certifi's; a python.org Python has neither, and then macOS' file serves."""
    ctx = ssl.create_default_context()
    try:
        import certifi
        ctx.load_verify_locations(certifi.where())
    except Exception:
        pass
    if not ctx.cert_store_stats().get("x509_ca"):
        try:
            ctx.load_verify_locations("/etc/ssl/cert.pem")
        except (OSError, ssl.SSLError):
            _tell_once("roots", "no list of trusted certificates was found; https pages will fail")
    ctx.set_alpn_protocols(["http/1.1"])
    return ctx


class _Wire(io.RawIOBase):
    """Bytes from the socket under one deadline and one total. A timeout per
    read alone would let a site that sends a byte a second go on for ever."""

    def __init__(self, sock, end_by):
        self.sock, self.end_by = sock, end_by
        self.got, self.most = 0, HEAD_MAX

    def readable(self):
        return True

    def readinto(self, b):
        left = self.end_by - time.monotonic()
        if left <= 0:
            raise socket.timeout()
        if self.got > self.most:
            raise Refused(SAY_BROKEN if self.most == HEAD_MAX else SAY_BIG)
        self.sock.settimeout(left)
        n = self.sock.recv_into(b)
        self.got += n
        return n

    def makefile(self, *_a, **_k):              # what HTTPResponse asks a socket for
        return io.BufferedReader(self, 4096)


class _Unpack:
    """gzip and deflate, never more than BODY_MAX bytes out."""

    def __init__(self, encoding):
        self.kind = (encoding or "").strip().lower()
        self.kind = {"x-gzip": "gzip", "identity": ""}.get(self.kind, self.kind)
        if self.kind not in ("", "gzip", "deflate"):
            raise Refused(SAY_PACKED)
        self.out, self.d, self.held, self.members, self.over = bytearray(), None, b"", 0, False

    def add(self, data):
        if not self.kind:
            self.out += data
            if len(self.out) > BODY_MAX:
                raise Refused(SAY_BIG)
            return
        if self.held:
            data, self.held = self.held + data, b""
        while data and not self.over:
            if self.d is None:
                if len(data) < 2:
                    self.held = data
                    return
                if self.members and data[:2] != b"\x1f\x8b":        # filler after the end
                    self.over = True
                    return
                self.members += 1
                if self.members > MEMBERS_MAX:
                    raise Refused(SAY_PACKED)
                bare = data[0] & 15 != 8 or (data[0] << 8 | data[1]) % 31
                self.d = zlib.decompressobj(31 if self.kind == "gzip" else -15 if bare else 15)
            try:
                self.out += self.d.decompress(data, BODY_MAX + 1 - len(self.out))
            except zlib.error:
                raise Refused(SAY_BROKEN)
            if len(self.out) > BODY_MAX:
                raise Refused(SAY_BIG)
            data = b""
            if self.d.eof:
                data, self.d = self.d.unused_data, None
                self.over = self.kind == "deflate"

    def done(self):
        if self.d is not None or (self.held and not self.members):
            raise Refused(SAY_CUT_OFF)
        return bytes(self.out)


class _Trail:
    """One page on its way: its clock, the address asked for, and every address
    that sent the reader on."""

    def __init__(self, url, end_by):
        self.first, self.end_by, self.seen = url, end_by, set()


class Net:
    """How a page is fetched. The arguments exist for the tests alone."""

    def __init__(self, resolve=_resolve, own_side=_own_side, connect=_connect, tls=_tls,
                 page_s=PAGE_S, networks=_networks):
        self._resolve, self._own_side, self._connect = resolve, own_side, connect
        self._make_tls, self._ctx, self._lock = tls, None, threading.Lock()
        self.page_s, self._networks = page_s, networks

    def tls(self):
        with self._lock:
            if self._ctx is None:
                self._ctx = self._make_tls()
            return self._ctx

    def look_up(self, name, port, end_by):
        """The addresses of a name, once, all of them public; or Refused."""
        box = []

        def work():
            try:
                box.append(self._resolve(name, port))
            except (OSError, UnicodeError):
                box.append([])

        t = threading.Thread(target=work, name="page-reader-name", daemon=True)
        t.start()                               # the system's look-up has no time limit
        t.join(max(0.0, end_by - time.monotonic()))
        if t.is_alive():
            raise socket.timeout()
        found = list(dict.fromkeys(box[0])) if box else []
        if not found:
            raise Refused(SAY_NO_NAME)
        if not all(public(ip) for ip in found):
            raise Refused(SAY_PRIVATE)
        return sorted(found, key=lambda ip: ":" in ip)      # IPv4 first

    def is_ours(self, ip, port, nets=()):
        a = ipaddress.ip_address(ip)
        if a.version == 4 and any(a in ipaddress.ip_network(n) for n in nets):
            return True
        try:
            own = ipaddress.ip_address(self._own_side(ip, port).split("%")[0])
        except (OSError, ValueError):
            return False                        # no way there: the connection says so
        if a.version != own.version:
            return False
        return a == own or (a.version == 6 and int(a) >> 64 == int(own) >> 64)

    def open(self, scheme, name, port, end_by):
        """A connected socket to one of the checked addresses."""
        found = self.look_up(name, port, end_by)
        nets = self._networks()
        if any(self.is_ours(ip, port, nets) for ip in found):
            raise Refused(SAY_PRIVATE)
        found = found[:TRIES_MAX]
        for i, ip in enumerate(found):
            left = end_by - time.monotonic()
            if left <= 0:
                break
            try:
                s = self._connect(ip, port, left if i == len(found) - 1 else min(left, TRY_S))
            except OSError:
                continue
            if scheme == "http":
                return s
            try:
                s.settimeout(max(0.01, end_by - time.monotonic()))
                return self.tls().wrap_socket(s, server_hostname=name)
            except BaseException:
                s.close()
                raise
        if time.monotonic() >= end_by:
            raise socket.timeout()
        raise Refused(SAY_NO_ANSWER)

    def get(self, url, end_by):
        """One hop: (plain address, status, headers, body or None)."""
        scheme, name, port, path, plain = split_url(url)
        check_policy(plain)
        s = self.open(scheme, name, port, end_by)
        try:
            s.settimeout(max(0.01, end_by - time.monotonic()))
            s.sendall(("GET %s HTTP/1.1\r\nHost: %s\r\nUser-Agent: %s\r\n"
                       "Accept: text/html,application/xhtml+xml,text/markdown;q=0.9,"
                       "text/plain;q=0.9,application/json;q=0.8,application/xml;q=0.8,*/*;q=0.5\r\n"
                       "Accept-Language: en,*;q=0.5\r\nAccept-Encoding: gzip, deflate\r\n"
                       "Connection: close\r\n\r\n"
                       % (path, urllib.parse.urlsplit(plain).netloc, AGENT)).encode("ascii"))
            wire = _Wire(s, end_by)
            r = http.client.HTTPResponse(wire, method="GET")
            r.begin()
            if r.status != 200:
                return plain, r.status, r.headers, None
            page_text.refuse_type(r.headers.get("Content-Type"))
            wire.most = BODY_MAX + 4 * HEAD_MAX
            unpack = _Unpack(r.headers.get("Content-Encoding"))
            if not unpack.kind and (r.length or 0) > BODY_MAX:
                raise Refused(SAY_BIG)
            while True:
                data = r.read(65536)
                if not data:
                    break
                unpack.add(data)
            if r.length:
                raise Refused(SAY_CUT_OFF)
            return plain, 200, r.headers, unpack.done()
        finally:
            s.close()

    def trail(self, url):
        return _Trail(url, time.monotonic() + self.page_s)

    def onward(self, plain, to, trail):
        """The address that the page `plain` sends its reader to, or Refused."""
        trail.seen.add(plain)
        if len(trail.seen) > HOPS_MAX:
            raise Refused(SAY_HOPS)
        try:
            url = urllib.parse.urldefrag(urllib.parse.urljoin(plain, to.strip()))[0]
        except ValueError:
            raise Refused(SAY_BROKEN)
        if split_url(url)[4] in trail.seen:
            raise Refused(SAY_ROUND)
        if _sign_in(url) and not _sign_in(trail.first):
            raise Refused(SAY_SENT_AWAY)
        return url

    def fetch(self, url, trail=None):
        """(final address, content type, body), or Refused / Unreadable."""
        trail = trail or self.trail(url)
        try:
            while True:
                plain, status, headers, body = self.get(url, trail.end_by)
                if status == 200:
                    return plain, headers.get("Content-Type") or "", body
                to = headers.get("Location")
                if status not in (301, 302, 303, 307, 308) or not to:
                    if headers.get("x-amzn-waf-action") or headers.get("cf-mitigated"):
                        raise Refused(page_text.SAY_ROBOT)
                    raise Refused(_say_status(status))
                url = self.onward(plain, to.encode("latin-1", "replace").decode("utf-8", "replace"), trail)
        except socket.timeout:                  # an OSError too, so it comes first
            raise Refused(SAY_LATE)
        except ssl.SSLCertVerificationError:
            raise Refused(SAY_CERT)
        except ssl.SSLError:
            raise Refused(SAY_TLS)
        except http.client.IncompleteRead:
            raise Refused(SAY_CUT_OFF)
        except (http.client.HTTPException, ValueError):
            raise Refused(SAY_BROKEN)
        except OSError:
            raise Refused(SAY_NO_ANSWER)


def _say_status(status):
    if status in _STATUS:
        return _STATUS[status]
    if 500 <= status < 600:
        return ("This website has a problem of its own right now (%d). Try again later, or "
                "look for another source" % status)
    return "This website gave no page (%d). Check the address, or search for the page" % status


_SIGN_IN_RE = re.compile(r"/(?:log-?_?in|sign-?_?in|sso|saml2?|authorize|authwall)(?:[/.;]|\Z)", re.I)


def _sign_in(url):
    p = urllib.parse.urlsplit(url)
    return bool(_SIGN_IN_RE.search(p.path)
                or re.match(r"(?:login|signin|accounts|sso|auth|idp)\.", p.hostname or ""))


# ---------------------------------------------------------------------------
# the reader, in a program of its own
# ---------------------------------------------------------------------------
# page_text.py goes through text that strangers wrote, and a page can be built to
# keep it busy for minutes. Inside Hermes that would stop every other thread, and
# nothing can end a thread. So each page gets a program of its own: this same
# Python on page_text.py, with nothing of Hermes in it (-I: no variables, no
# folder of its own on the path; -S: none of Hermes' packages), an empty
# environment and its own process group. It is killed at the end, whatever it did.
# There is no way round it: when it does not start, no page is read. Its answer is
# as much a stranger's as the page is, and _checked() takes it for that.
_TEXT_PY = os.path.join(os.path.dirname(os.path.abspath(__file__)), "page_text.py")
_room = threading.BoundedSemaphore(AT_ONCE)     # for all calls together
_running, _running_lock, _over = set(), threading.Lock(), False


def _program(wall):
    return [sys.executable, "-I", "-S", "-B", _TEXT_PY, "%.2f" % wall, str(MEMORY_MAX)]


def _memory(pid, _lib=[]):
    """What a program holds, in bytes, as Activity Monitor counts it; 0 when
    macOS does not say. It also has a limit of its own, see page_text.py."""
    try:
        if not _lib:
            _lib.append(ctypes.CDLL("/usr/lib/libproc.dylib"))
        info = (ctypes.c_uint64 * 32)()             # rusage_info_v0: 16 bytes, then 10 numbers
        return info[9] if _lib[0].proc_pid_rusage(pid, 0, ctypes.byref(info)) == 0 else 0
    except (OSError, AttributeError):
        return 0


def _kill(p):
    """The whole group, before anybody asked how the program ended: until then
    its number cannot belong to another one."""
    try:
        os.killpg(p.pid, signal.SIGKILL)
    except OSError:                                 # it is over already
        pass


def _end_all():
    global _over
    with _running_lock:
        _over = True
        for p in _running:
            _kill(p)


atexit.register(_end_all)


def _ask(argv, question, body, end_by):
    """All that the program wrote, or Refused. It is dead when this comes back."""
    try:
        p = subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                             env={}, cwd="/", close_fds=True, start_new_session=True, bufsize=0)
    except (OSError, TypeError, ValueError, RuntimeError, subprocess.SubprocessError) as e:
        logger.warning("page-reader: the reading program did not start: %s", type(e).__name__)
        raise Refused(SAY_NO_START)
    out, parts, look = bytearray(), [memoryview(body), memoryview(question)], 0.0
    try:
        with _running_lock:
            _running.add(p)
            if _over:                               # Hermes is on its way out
                raise Refused(SAY_NO_START)
        with selectors.DefaultSelector() as sel:
            for f, what in ((p.stdin, selectors.EVENT_WRITE), (p.stdout, selectors.EVENT_READ)):
                os.set_blocking(f.fileno(), False)
                sel.register(f, what)
            while True:
                now = time.monotonic()
                if now >= end_by:
                    raise Refused(SAY_SLOW)
                if now >= look:
                    look = now + MEMORY_LOOK_S
                    if _memory(p.pid) > MEMORY_MAX:
                        raise Refused(SAY_HEAVY)
                for key, _what in sel.select(min(end_by, look) - now):
                    if key.fileobj is p.stdin:
                        try:
                            parts[-1] = parts[-1][os.write(key.fd, parts[-1][:65536]):]
                        except BlockingIOError:
                            continue
                        except OSError:             # it reads no more; what it wrote is still to come
                            parts.clear()
                        while parts and not parts[-1]:
                            parts.pop()
                        if not parts:               # stays open: the program ends when it closes
                            sel.unregister(p.stdin)
                        continue
                    try:
                        data = os.read(key.fd, 65536)
                    except BlockingIOError:
                        continue
                    if not data:
                        if not out:                 # it ended by itself, or is about to: how?
                            with contextlib.suppress(subprocess.TimeoutExpired):
                                p.wait(max(0.0, min(.5, end_by - time.monotonic())))
                            if (p.returncode or 0) > 0:
                                logger.warning("page-reader: the reading program ended with %d", p.returncode)
                                raise Refused(SAY_ENDED)
                        return bytes(out)
                    out += data
                    if len(out) > ANSWER_MAX:
                        raise Refused(SAY_UNREAD)
    finally:
        _kill(p)
        try:
            p.wait(1)
        except subprocess.TimeoutExpired:           # Python asks again at the next program it starts
            pass
        p.stdin.close()
        p.stdout.close()
        with _running_lock:
            _running.discard(p)
        if p.returncode in (-signal.SIGALRM, -signal.SIGXCPU):
            raise Refused(SAY_SLOW)


def _checked(raw):
    """The answer as page_text.read() would have given it, or its exceptions."""
    def words(v, most):
        if type(v) is not str or len(v) > most:
            raise ValueError
        v.encode("utf-8")                           # half a character is an error too
        return v

    try:
        x = json.loads(raw.decode("utf-8"))
        if type(x) is not dict:
            raise ValueError
        if len(x) == 1:
            (what, v), = x.items()
            v = page_text.one_line(words(v, 6000))
            if what == "onward" and v:
                raise page_text.Onward(v)
            if what == "no" and v and not v.startswith("Blocked"):
                raise page_text.Unreadable(v)
            if what == "broken" and re.match(r"\w{1,60}\Z", v):
                logger.warning("page-reader: a page could not be read: %s", v)
                raise Refused(SAY_HEAVY if v == "MemoryError" else SAY_UNREAD)
            raise ValueError
        out = {"text": words(x.pop("text"), page_text.TEXT_MAX + 2000), "cut": x.pop("cut"), "kind": x.pop("kind"),
               "title": page_text.one_line(words(x.pop("title"), page_text.TITLE_MAX))}
        out.update({k: page_text.one_line(words(x.pop(k), 400)) for k in ("published", "description") if k in x})
        if x or type(out["cut"]) is not bool or not out["text"].strip() \
                or out["kind"] not in ("html", "feed", "json", "xml", "text"):
            raise ValueError
        return out
    except (ValueError, KeyError, TypeError, RecursionError):
        raise Refused(SAY_UNREAD)


def read_apart(body, kind, url, end_by, program=_program):
    """page_text.read() in a program of its own. `program` is for the tests."""
    end_by = min(end_by, time.monotonic() + READ_S)
    if not _room.acquire(timeout=max(0.0, end_by - time.monotonic())):
        raise Refused(SAY_SLOW)
    try:
        question = json.dumps({"type": kind[:1000], "url": url, "length": len(body)}).encode("ascii") + b"\n"
        return _checked(_ask(program(max(.1, end_by - time.monotonic())), question, body, end_by))
    finally:
        _room.release()


# ---------------------------------------------------------------------------
# the provider
# ---------------------------------------------------------------------------
class PageReader(_Base):
    def __init__(self, net=None, program=_program):
        self._net, self._program = net or Net(), program

    @property
    def name(self):
        return NAME

    @property
    def display_name(self):
        return "Page reader (this Mac)"

    def is_available(self):
        return True

    def supports_search(self):
        return False

    def supports_extract(self):
        return True

    def search(self, query, limit=5):
        return {"success": False, "error": "The page reader opens pages. It cannot search"}

    def get_setup_schema(self):
        return {"name": self.display_name, "badge": "free · local", "env_vars": [],
                "tag": "Reads pages straight from this Mac. It cannot search"}

    def extract(self, urls, **_kwargs):
        """One entry per address, in order. Never raises."""
        urls = [urls] if isinstance(urls, str) else list(urls or [])
        rows = [_failed(u, SAY_MORE) if i >= PAGES_MAX else None for i, u in enumerate(urls)]
        todo = list(range(min(len(urls), PAGES_MAX)))
        lock = threading.Lock()

        def work():
            while True:
                with lock:
                    if not todo:
                        return
                    i = todo.pop(0)
                rows[i] = self.read_page(urls[i])

        threads = [threading.Thread(target=work, name="page-reader", daemon=True)
                   for _ in range(min(AT_ONCE, len(todo)))]
        for t in threads:
            t.start()
        # A guard only: each page has its own clock.
        end_by = time.monotonic() + 2 * (self._net.page_s + 10)
        for t in threads:
            t.join(max(0.0, end_by - time.monotonic()))
        return [r if r is not None else _failed(urls[i], SAY_LATE) for i, r in enumerate(list(rows))]

    def read_page(self, url):
        asked = url
        try:
            trail = self._net.trail(url)
            while True:
                final, kind, body = self._net.fetch(url, trail)
                try:
                    got = page_text.finish(read_apart(body, kind, final, trail.end_by, self._program))
                    break
                except page_text.Onward as e:
                    url = self._net.onward(final, e.to, trail)
        except Refused as e:
            return _failed(asked, str(e), e.policy)
        except page_text.Unreadable as e:
            return _failed(asked, str(e))
        except Exception as e:
            logger.warning("page-reader: a page could not be read: %s", type(e).__name__)
            return _failed(asked, SAY_BROKEN)
        about = {"sourceURL": asked, "kind": got["kind"], "cut": got["cut"]}
        about.update({k: got[k] for k in ("published", "description") if got.get(k)})
        return {"url": page_text.calm_url(final), "title": got["title"], "content": got["text"],
                "raw_content": got["text"], "metadata": about}


def _failed(url, say, policy=None):
    say = page_text.calm(page_text.neutralise(say))
    row = {"url": page_text.calm_url(page_text.neutralise(page_text.one_line(url, 500))) if isinstance(url, str) else "", "title": "",
           "content": "", "error": say if re.search(r"(?:\.|://\S+)\Z", say) else say + "."}
    if policy is not None:
        row["blocked_by_policy"] = policy
    return row


def register(ctx):
    add = getattr(ctx, "register_web_search_provider", None)
    if add is None:
        logger.warning("page-reader: this Hermes takes no web providers, nothing registered")
        return
    add(PageReader())
