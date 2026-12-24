#!/usr/bin/env python3
"""tools/sandbox.sh and the recipe of the sandbox computer's image.

Nothing is built or downloaded: the docker program is a pretend one that writes
down its arguments, the engine's socket is a pretend one, HOME is a scratch
folder, and the person at the keyboard is a pseudo-terminal.

  * the list the owner sees is what the recipe fetches, byte for byte, and
    every checksum in the recipe can really end the build;
  * no terminal, no `yes`, OrbStack off, little disk, little memory: nothing is
    built, nothing is written;
  * a failed build or self-test leaves no setup record, no plugin and no image;
  * `remove` takes away what setup wrote down and nothing else, by ID;
  * no prune, no password, no restart, nothing started.
"""
import atexit
import hashlib
import json
import os
import pty
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import termios

_HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get("HERMES_REPO") or os.path.dirname(os.path.dirname(os.path.dirname(_HERE)))
sys.path.insert(0, os.path.join(REPO, "tools", "tests", "lib"))
import fake_docker as fake  # noqa: E402

TOP = tempfile.mkdtemp(prefix="sbxs")
atexit.register(shutil.rmtree, TOP, True)
ENGINE = fake.FakeEngine()
N = [0, 0]


def ck(name, cond, extra=""):
    N[0 if cond else 1] += 1
    print("  ok   %s" % name if cond else "  FAIL %s  %r" % (name, extra), flush=True)
    return bool(cond)


def read(*p):
    with open(os.path.join(REPO, *p), encoding="utf-8") as f:
        return f.read()


# ================================================================ A. the recipe
print("A. the recipe, read")
DOCKER, LOCK, SH = read("tools", "sandbox", "Dockerfile"), read("tools", "sandbox", "image.lock"), read("tools", "sandbox.sh")
CODE = "\n".join(x for x in DOCKER.split("\n") if not x.startswith("#"))
ROWS = [x.split(" ") for x in LOCK.split("\n") if x and not x.startswith("#")]
NEW_DEBS = [r for r in ROWS if r[5] != "base"]
DEBIAN = ("bfacad4ca61899ce20d4a0d439f29339f66541561b67506364efb88e27dee870",
          "e2bbd9e44cfdc8965357ce3ceabd4db72ed477f42f2ecc4e5ca06841afb78a04",
          "583e0084350ed44c95738e8ffcc90109bef96541777828844ba7086c9f3c2f43")
NOCA = "7c95b7f645734ce7fa41940b741baae31adf52d85876af49b8fee0231841c844"
BASE = "faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979"

ck("one base image, by digest, for arm64", re.findall(r"^FROM (.*)$", CODE, re.M)
   == ["--platform=linux/arm64 debian:trixie-slim@sha256:" + BASE])
ck("no syntax line, which would fetch one more image", not re.search(r"^#\s*(syntax|escape)\s*=", DOCKER, re.M | re.I))
ck("the lock is the one that was worked out", hashlib.sha256(LOCK.encode()).hexdigest()
   == "718b0ed3b39678b2c9910067ca2b01f7b8819cf186da97c9b07e2f8435d167ad")
ck("276 packages, 198 of them new, 209,992,708 bytes",
   (len(ROWS), len(NEW_DEBS), sum(int(r[3]) for r in NEW_DEBS)) == (276, 198, 209992708))

urls = sorted(set(re.findall(r"https?://[^\s\"';\\]+", CODE)))
ck("it fetches from two places only", urls == [
    "http://snapshot.debian.org/archive",
    "https://github.com/NVIDIA/NOCA/releases/download/v0.0.1/noca-controllers-linux-arm64-v0.0.1.tar.gz"], urls)
ck("nothing is fetched by ADD, pip or npm", not re.search(r"^ADD |\bpip3? |\bnpm |\bnpx |\bwget |git clone", CODE, re.M))
runs = re.findall(r"^RUN ((?:.*\\\n)*.*)$", CODE, re.M)
ck("two steps that download: Debian, then NVIDIA", len(runs) == 3 and "apt-get" in runs[0] and "curl -fsSL" not in runs[0]
   and "curl -fsSL" in runs[1] and "apt-get" not in runs[1])
# BuildKit gives a folder that COPY has to make the files' own mode. With 0644
# nobody but root can enter it, and Chromium ran without its policy (live run).
ck("the third only makes folders everybody can enter, before our files go in",
   runs[2:] == ["install -d -m 0755 /etc/chromium/policies /etc/chromium/policies/managed /usr/share/hermes-sandbox"], runs[2:])
ck("no file of ours lands in a folder that COPY would lock",
   all(os.path.dirname(to) in runs[2].split() for to in re.findall(r"^COPY --chmod=0644 .* (\S+)$", CODE, re.M)))
last_run = CODE.rindex("\nRUN ")
ck("our own programs come after both", all(CODE.index(x) > last_run for x in ("app/start.py", "hermes.json", "NOTICE.md")))
ck("https only for NVIDIA's file, on a redirect too", "--proto '=https' --proto-redir '=https'" in runs[1])
ck("the archive is checked before it is unpacked", runs[1].index("sha256sum -c") < runs[1].index("tar -xzf"))
ck("NVIDIA's licence files stay", not re.search(r"rm [^;]*(LICENSE|NOTICE|THIRD|third_party)", runs[1])
   and "test -s LICENSE" in runs[1])
ck("the base's own package list is replaced, not kept beside ours", "> /etc/apt/sources.list.d/debian.sources" in runs[0])
ck("a list that cannot be fetched is an error", "APT::Update::Error-Mode=any" in runs[0])
ck("Debian's signature is still asked for", "Signed-By" in runs[0] and not re.search(
    r"trusted\s*[:=]|allow-unauthenticated|AllowInsecure|--force-yes", CODE, re.I))
ck("only an unprivileged user runs", re.findall(r"^USER (.*)$", CODE, re.M) == ["10001:10001"]
   and CODE.index("\nUSER ") > last_run)
ck("two users, one group", re.search(r"--uid 10001 --gid 10001 .* sbx;", runs[0]) and re.search(r"--uid 10002 --gid 10001 .* gate;", runs[0]))
ck("the guard's folder: its own, readable for the group only", "install -d -o 10002 -g 10001 -m 0750 /s;" in runs[0])
ck("no program keeps set-user rights, taken after the install",
   runs[0].index("chmod a-s") > runs[0].index("apt-get -o Acquire::Retries=5 install"))
ck("Debian's Chromium switches are gone", "rm -rf /etc/chromium.d;" in runs[0])
ck("it starts start.py, and there is no default command", re.findall(r"^ENTRYPOINT (.*)$", CODE, re.M)
   == ['["/usr/bin/python3", "-I", "-S", "-u", "/opt/hermes/start.py"]'] and not re.search(r"^CMD", CODE, re.M))
ck("the environment of the design", re.findall(r"^ENV (.*)$", CODE, re.M) == [
    "DISPLAY=:99 ACCESSIBILITY_ENABLED=1 GSETTINGS_BACKEND=memory ANONYMIZED_TELEMETRY=false LANG=C.UTF-8"])
app = sorted(x for x in os.listdir(os.path.join(REPO, "tools", "sandbox", "app")) if not x.startswith(("__", ".")))
copied = re.search(r"^COPY --chmod=0755 (.*) /opt/hermes/$", CODE, re.M)
ck("all five of our programs go in, by name", app == ["chromium.sh", "client.py", "gate.py", "relay.py", "start.py"]
   and copied and sorted(copied.group(1).split()) == ["app/" + x for x in app], (app, copied and copied.group(1)))
ck("everything that is copied is there", all(os.path.isfile(os.path.join(REPO, "tools", "sandbox", x))
                                              for m in re.findall(r"^COPY --chmod=\d+ (.*) \S+$", CODE, re.M) for x in m.split()))

for i, r in enumerate(runs):
    body = re.sub(r"^--mount=\S+\s+", "", r).replace("\\\n", "")         # as docker joins the lines
    p = subprocess.run(["/bin/bash", "-n"], input=body, text=True, capture_output=True, timeout=20)
    ck("step %d is correct bash" % (i + 1), p.returncode == 0, p.stderr)


def piece(text, start, end):
    i = text.index(start)
    return text[i:text.index(end, i) + len(end)].replace("\\\n", "")


def bash(script, cwd):
    return subprocess.run(["/bin/bash", "-euo", "pipefail", "-c", script], cwd=cwd, text=True,
                          capture_output=True, timeout=20)


lab = os.path.join(TOP, "lab")
os.makedirs(lab)
loop = piece(runs[0], "for h in ", "done;").replace("/tmp/lists", "lists") + " echo passed"
good = ["%s  /var/lib/apt/lists/x%d_InRelease\n" % (h, i) for i, h in enumerate(DEBIAN)]
for label, lines, want in [("three right lists pass", good, True), ("the last one wrong", good[:2] + ["0" * 64 + "  x\n"], False),
                           ("the first one wrong", ["0" * 64 + "  x\n"] + good[1:], False), ("one missing", good[1:], False),
                           ("none", [], False)]:
    with open(os.path.join(lab, "lists"), "w") as f:
        f.write("".join(lines))
    p = bash(loop, lab)
    ck("Debian's lists: %s" % label, (p.returncode == 0 and "passed" in p.stdout) == want
       and (p.returncode != 0) != want, (p.returncode, p.stdout[-80:]))
comp = piece(runs[0], "grep -v '^#' ", "exit 1; };").replace("/usr/share/hermes-sandbox/", "").replace("/tmp/", "")
comp = "dpkg-query() { cat installed; }; " + comp + " echo passed"
shutil.copy(os.path.join(REPO, "tools", "sandbox", "image.lock"), lab)
right = [" ".join(r[:3]) + "\n" for r in ROWS][::-1]
for label, lines, want in [("exactly the lock's", right, True), ("one more", right + ["evil 1.0 arm64\n"], False),
                           ("one less", right[1:], False),
                           ("another version", [right[0].replace(" ", " 9", 1)] + right[1:], False)]:
    with open(os.path.join(lab, "installed"), "w") as f:
        f.write("".join(lines))
    p = bash(comp, lab)
    ck("installed packages: %s" % label, (p.returncode == 0 and "passed" in p.stdout) == want
       and (p.returncode != 0) != want, (p.returncode, p.stdout[-80:]))
if shutil.which("shasum"):
    with open(os.path.join(lab, "noca.tgz"), "w") as f:
        f.write("not NVIDIA's")
    chk = piece(runs[1], 'echo "' + NOCA, "sha256sum -c -;").replace("/dl/", "")
    p = bash("sha256sum() { shasum -a 256 \"$@\"; }; " + chk + " echo passed", lab)
    ck("another archive ends the build", p.returncode != 0 and "passed" not in p.stdout, p.stdout)

pol = json.loads(read("tools", "sandbox", "hermes.json"))
# The two names are asked for by Chromium and browser-use themselves, at every start
# (live run). "Direct" means nowhere here: no network, and chromium.sh gives no name an address.
ck("Chromium's rules: always the guard, loopback included; two callers of its own go nowhere", pol.get("ProxySettings") == {
    "ProxyMode": "fixed_servers", "ProxyServer": "http://127.0.0.1:3128",
    "ProxyBypassList": "<-loopback>,update.googleapis.com,redirector.gvt1.com,cf.browser-use.com"}, pol.get("ProxySettings"))
ck("a direct call finds no address", '--host-resolver-rules="MAP * ~NOTFOUND , EXCLUDE 127.0.0.1"' in read("tools", "sandbox", "app", "chromium.sh"))
ck("Chromium's rules: no way beside it", pol.get("QuicAllowed") is False and pol.get("DnsOverHttpsMode") == "off"
   and pol.get("BuiltInDnsClientEnabled") is False and pol.get("WebRtcIPHandling") == "disable_non_proxied_udp")
OFF = ("SyncDisabled BlockExternalExtensions Disable3DAPIs", "MetricsReportingEnabled ComponentUpdatesEnabled PasswordManagerEnabled "
       "AutofillAddressEnabled AutofillCreditCardEnabled SearchSuggestEnabled SpellCheckServiceEnabled TranslateEnabled "
       "BackgroundModeEnabled EnableMediaRouter UrlKeyedAnonymizedDataCollectionEnabled DomainReliabilityAllowed "
       "OptimizationGuideFetchingEnabled BrowserNetworkTimeQueriesEnabled DNSInterceptionChecksEnabled AudioCaptureAllowed "
       "VideoCaptureAllowed ScreenCaptureAllowed PrintingEnabled SafeBrowsingExtendedReportingEnabled")
ck("Chromium's rules: nothing of its own goes out", all(pol.get(x) is True for x in OFF[0].split())
   and all(pol.get(x) is False for x in OFF[1].split()) and pol.get("BrowserSignin") == 0 and pol.get("SafeBrowsingProtectionLevel") == 0
   and pol.get("NetworkPredictionOptions") == 2 and pol.get("ExtensionInstallBlocklist") == ["*"],
   [x for x in OFF[0].split() if pol.get(x) is not True] + [x for x in OFF[1].split() if pol.get(x) is not False])
ck("the browser service needs the debug port, so no rule closes it", "RemoteDebuggingAllowed" not in pol)
note = " ".join(read("tools", "sandbox", "NOTICE.md").split())
ck("the notice says whose the parts are", all(x in note for x in (
    "NVIDIA", "Apache-2.0", "v0.0.1", "unmodified", "no file from NVIDIA", "not made, sponsored or approved by NVIDIA")))
for d, _, files in os.walk(os.path.join(REPO, "tools", "sandbox")):
    if os.path.basename(d) == "__pycache__":
        continue
    for n in files:
        with open(os.path.join(d, n), encoding="utf-8") as f:
            if re.search(r"/Users/(?!\$)", f.read()):
                ck("no home path in " + n, False)

# ---------------------------------------------------------------- the list
print("B. the list the owner sees")
shown = SH[SH.index("<<'LIST'"):SH.index("\nLIST\n")]
sizes = [int(x.replace(",", "")) for x in re.findall(r"([\d,]{9,}) bytes", shown)]
ck("four downloads and their sum", len(sizes) == 5 and sum(sizes[:4]) == sizes[4] == 405979390, sizes)
ck("the sizes are those of the facts", sizes[:4] == [30284291, sum(int(r[3]) for r in NEW_DEBS), 10180765, 155521626])
ck("every checksum of the recipe is on it, and no other",
   sorted(re.findall(r"\b[0-9a-f]{64}\b", shown)) == sorted((BASE, NOCA) + DEBIAN) == sorted(re.findall(r"\b[0-9a-f]{64}\b", CODE)))
ck("the number of packages is right", "%d Debian packages" % len(NEW_DEBS) in shown)
chromium = [r[1] for r in ROWS if r[0] == "chromium"][0]
ck("so is Chromium's version", "Chromium %s," % chromium.split("-")[0] in shown, chromium)
ck("it says macOS itself is left alone", "Nothing is installed on macOS itself." in shown)

# ================================================================ the scratch Mac
PRETEND = r'''
import json, os, re, sys
home, argv = os.environ["HOME"], sys.argv[1:]
d = os.path.join(home, "engine")
def load(n, v):
    try:
        with open(os.path.join(d, n)) as f: return json.load(f)
    except OSError: return v
def save(n, v):
    with open(os.path.join(d, n), "w") as f: json.dump(v, f)
with open(os.path.join(d, "log"), "a") as f:
    f.write(json.dumps({"argv": argv, "env": sorted(os.environ), "tty": os.isatty(0)}) + "\n")
r = argv[4:]
plan, images = load("plan", {}), load("images", {})
if r[:2] == ["buildx", "build"]:
    print("#1 pretend build")
    if plan.get("touch"):
        with open(plan["touch"], "a") as f: f.write("\n# changed\n")
    if plan.get("build"):
        sys.stderr.write("ERROR: WRONG CHECKSUM\n"); sys.exit(plan["build"])
    new = plan.get("id", "sha256:" + "a" * 64)
    images[new] = 1; save("images", images)
    if not plan.get("noid"):
        with open(r[r.index("--iidfile") + 1], "w") as f: f.write(new)
    sys.exit(0)
if r[:2] == ["image", "rm"]:
    if plan.get("busy") or r[-1] not in images:
        sys.stderr.write("Error: No such image or in use: %s\n" % r[-1]); sys.exit(1)
    del images[r[-1]]; save("images", images); sys.exit(0)
if r[:2] == ["image", "inspect"]:
    if r[-1] not in images:
        sys.stderr.write("Error: No such image: %s\n" % r[-1]); sys.exit(1)
    print(json.dumps({"Id": r[-1], "Size": 1050000123, "Created": "2026-12-22T00:00:00Z", "Config": {"Labels": None if images[r[-1]] == 0 else {
        "hermes.sandbox.image": "1", "hermes.sandbox.proto": "1", "hermes.sandbox.recipe": "0" * 64}}}))
    sys.exit(0)
os.execv(os.path.join(home, "fake-docker", "pretend-docker"), ["pretend-docker"] + argv)
'''
A_ID, B_ID = "sha256:" + "a" * 64, "sha256:" + "b" * 64
CONFIG = "model:\n  default: some/model\nplugins:\n  enabled:\n    - tool-budget\n"


class Mac:
    """A home, a copy of the parts the script uses, and the programs it may meet."""
    n = 0

    def __init__(self, gb=64, free_kb=90000000, arm=1, config=CONFIG):
        Mac.n += 1
        self.home = os.path.join(TOP, "h%d" % Mac.n)
        self.tree, self.bin = os.path.join(TOP, "t%d" % Mac.n), os.path.join(self.home, "bin")
        self.hermes, self.sbx = os.path.join(self.home, ".hermes"), os.path.join(self.home, ".hermes", "dashboard", "sandbox")
        self.setup, self.link = os.path.join(self.sbx, "setup.json"), os.path.join(self.hermes, "plugins", "sandbox-computer")
        for d in (self.bin, self.hermes, os.path.join(self.home, "engine"), os.path.join(self.tree, "dashboard"),
                  os.path.join(self.tree, "tools"), os.path.join(self.tree, "hermes-plugins")):
            os.makedirs(d)
        skip = shutil.ignore_patterns("__pycache__")
        for p in ("dashboard/sandbox_box.py", "dashboard/untrusted.py", "tools/sandbox.sh", "hermes-plugins/plugin_enable.py"):
            shutil.copy2(os.path.join(REPO, p), os.path.join(self.tree, p))
        for p in ("tools/sandbox", "hermes-plugins/sandbox-computer"):
            shutil.copytree(os.path.join(REPO, p), os.path.join(self.tree, p), ignore=skip)
        if config is not None:
            self.write(os.path.join(self.hermes, "config.yaml"), config)
        fake.install(self.home)
        eng = os.path.join(self.home, "engine")
        self.write(os.path.join(eng, "pretend.py"), PRETEND)
        self.prog(os.path.join(eng, "pretend"), 'exec "%s" -I -S "%s/pretend.py" "$@"' % (sys.executable, eng))
        self.prog(os.path.join(eng, "docker-buildx"), "exit 9")
        self.tool("python3.14", 'exec "%s" "$@"' % sys.executable)
        self.tool("sysctl", 'case "$2" in hw.optional.arm64) echo %d ;; hw.memsize) echo %d ;; esac' % (arm, gb << 30))
        self.tool("df", 'echo "Filesystem 1024-blocks Used Available Capacity Mounted on"; '
                        'echo "/dev/disk3s5 948404040 1 %d 1%% /System/Volumes/Data"' % free_kb)
        for t in ("launchctl", "sudo", "open", "curl", "osascript"):
            self.tool(t, 'echo "%s $*" >> "%s/forbidden"' % (t, self.home))
        self.sock = ENGINE.path

    def write(self, path, text):
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)

    def prog(self, path, body):
        self.write(path, "#!/bin/sh\n" + body + "\n")
        os.chmod(path, 0o755)

    def tool(self, name, body):
        self.prog(os.path.join(self.bin, name), body)

    def plan(self, **kw):
        self.write(os.path.join(self.home, "engine", "plan"), json.dumps(kw))

    def images(self, *ids, theirs=()):
        """`theirs`: images that nobody built with this script (no label of ours)."""
        self.write(os.path.join(self.home, "engine", "images"), json.dumps({**{i: 1 for i in ids}, **{i: 0 for i in theirs}}))

    def left(self):
        try:
            with open(os.path.join(self.home, "engine", "images")) as f:
                return sorted(json.load(f))
        except OSError:
            return []

    def calls(self):
        """What the docker program was asked, without the four words in front."""
        try:
            with open(os.path.join(self.home, "engine", "log")) as f:
                return [json.loads(x) for x in f]
        except OSError:
            return []

    def words(self):
        return [c["argv"][4:] for c in self.calls()]

    def run(self, *args, typed=None, limit=90, **env):
        """typed=None: no terminal. "" = the person presses ctrl-D."""
        e = {"HOME": self.home, "PATH": self.bin + ":/usr/bin:/bin", "HERMES_TESTS_OFFLINE": "1", "TERM": "dumb",
             "HERMES_SBX_DOCKER": os.path.join(self.home, "engine", "pretend"), "HERMES_SBX_SOCK": self.sock,
             "DOCKER_HOST": "tcp://127.0.0.1:1", "DOCKER_CONTEXT": "other", "BUILDX_BUILDER": "other", "HTTP_PROXY": "http://127.0.0.1:1",
             "PYTHONPATH": os.environ.get("PYTHONPATH", "")}
        e.update(env)
        m = s = None
        try:
            if typed is not None:
                m, s = pty.openpty()
                a = termios.tcgetattr(s)
                a[3] &= ~termios.ECHO            # an echo nobody reads keeps the script from ending (macOS)
                termios.tcsetattr(s, termios.TCSANOW, a)
                os.write(m, (typed + "\n").encode() if typed else b"\x04")
            p = subprocess.run(["/bin/bash", os.path.join(self.tree, "tools", "sandbox.sh"), *args], env=e, cwd="/",
                               stdin=subprocess.DEVNULL if s is None else s, stdout=subprocess.PIPE,
                               stderr=subprocess.STDOUT, start_new_session=True, timeout=limit)
        finally:
            for x in (m, s):
                if x is not None:
                    os.close(x)
        self.out = p.stdout.decode("utf-8", "replace")
        ALL.append(self)
        return p.returncode

    def record(self):
        try:
            with open(self.setup) as f:
                return json.load(f)
        except OSError:
            return None

    def config(self):
        with open(os.path.join(self.hermes, "config.yaml")) as f:
            return f.read()

    def snapshot(self):
        out = {}
        for d, dirs, files in os.walk(self.home):
            if d == self.home:
                dirs[:] = [x for x in dirs if x not in ("engine", "fake-docker", "bin")]
            for n in dirs + files:
                p = os.path.join(d, n)
                st = os.lstat(p)
                out[os.path.relpath(p, self.home)] = (st.st_mode, st.st_mtime_ns, st.st_size if n in files else 0)
        return out


ALL = []


def untouched(mac, before):
    return mac.snapshot() == before


# ================================================================ C. it does not begin
print("C. it does not begin")
m = Mac()
was = m.snapshot()
ck("no word: a short help", m.run() == 0 and all("sandbox.sh " + w in m.out for w in ("setup", "status", "remove")) and not m.calls())
ck("an unknown word: help, 2", m.run("install") == 2 and not m.calls())
ck("a word too many: help, 2", m.run("setup", "--yes", typed="yes") == 2 and not m.calls())
for w in ("setup", "remove"):
    ck("%s without a terminal: 2, docker not asked" % w, m.run(w) == 2 and m.out.strip() == "This needs a person at the keyboard."
       and not m.calls(), m.out)
for t in ("", "y", "YES", "yes please", "no", " yes"):
    rc = m.run("setup", typed=t)
    ck("answer %r: nothing is built" % t, rc == 1 and "Nothing was downloaded or changed." in m.out
       and "Type yes to download and build:" in m.out, (rc, m.out[-200:]))
ck("before a yes docker was only asked what runs", {w[0] for w in m.words()} == {"ps"}, m.words()[:3])
ck("the list stood above the question", m.out.index("405,979,390") < m.out.index("Type yes"))
ck("nothing was written", untouched(m, was))

for label, kw, text in [("1 GB free", {"free_kb": 1000000}, "It needs 3 GB"),
                        ("just under 3 GB free", {"free_kb": 2929687}, "It needs 3 GB"),
                        ("8 GB of memory", {"gb": 8}, "needs at least 16 GB"),
                        ("an Intel Mac", {"arm": 0}, "Apple silicon")]:
    m = Mac(**kw)
    was = m.snapshot()
    ck("%s: stops before the question" % label, m.run("setup", typed="yes") == 1 and text in m.out
       and "Type yes" not in m.out and not m.calls() and untouched(m, was), m.out[-300:])
m = Mac()
m.sock = os.path.join(TOP, "nobody")
was = m.snapshot()
ck("OrbStack is off: says so, starts nothing, never runs docker", m.run("setup", typed="yes") == 1
   and "OrbStack does not answer" in m.out and "Type yes" not in m.out and not m.calls() and untouched(m, was), m.out[-300:])
m = Mac()
fake.plan(m.home, {"ps": [{"out": "c" * 64 + "\n"}]})
ck("one is running: stops", m.run("setup", typed="yes") == 1 and "is running, or one was left over" in m.out
   and [w[0] for w in m.words()] == ["ps"], (m.out[-300:], m.words()))
m = Mac()
fake.plan(m.home, {"ps": [{"code": 1, "err": "no"}]})
ck("docker says nothing useful: stops", m.run("setup", typed="yes") == 1 and "Docker did not answer" in m.out
   and "Type yes" not in m.out, m.out[-300:])
m = Mac()
m.tool("id", "echo 0")
ck("with sudo: stops", m.run("setup", typed="yes") == 1 and "without sudo" in m.out and not m.calls(), m.out[-300:])

# ================================================================ D. it is set up
print("D. it is set up")
m = Mac(gb=16)
rc = m.run("setup", typed="yes")
rec = m.record()
ck("setup ends well", rc == 0 and "The sandbox computer is ready." in m.out, (rc, m.out[-1500:]))
ck("16 GB of memory: goes on, and says it will be tight", "this will be tight" in m.out)
words = m.words()
builds = [w for w in words if w[0] == "buildx"]
recipe = subprocess.run([sys.executable, "-B", os.path.join(m.tree, "dashboard", "sandbox_box.py"), "recipe",
                         os.path.join(m.tree, "tools", "sandbox")], capture_output=True, text=True, timeout=30).stdout.strip()
b = builds[0] if len(builds) == 1 else []
iid = b[b.index("--iidfile") + 1] if "--iidfile" in b else ""
tree = os.path.realpath(m.tree)
ck("one build, with exactly these words", b == [
    "buildx", "build", "--builder", "default", "--progress", "plain", "--platform", "linux/arm64",
    "--provenance=false", "--sbom=false", "--build-arg", "SOURCE_DATE_EPOCH=1797897600",
    "--label", "hermes.sandbox.image=1", "--label", "hermes.sandbox.proto=1", "--label", "hermes.sandbox.recipe=" + recipe,
    "--iidfile", iid, "-t", "hermes-sandbox:1", tree + "/tools/sandbox"], b)
ck("every call names our socket and our own empty settings", all(c["argv"][:4] == [
    "--host", "unix://" + ENGINE.path, "--config", m.sbx + "/docker-config"] for c in m.calls()))
ck("nothing of the caller's environment reaches docker", all(
    not [k for k in c["env"] if k.startswith(("DOCKER", "BUILD", "HTTP", "PYTHON", "HERMES"))] for c in m.calls()),
   m.calls()[0]["env"])
ck("docker never gets the terminal", not any(c["tty"] for c in m.calls()))
kinds = [w[0] for w in words]
ck("order: look, build, self-test", kinds[0] == "ps" and kinds[1] == "buildx" and "run" in kinds[2:], kinds[:6])
ck("the record: this image, this recipe, its size", rec and rec["image"] == A_ID and rec["recipe"] == recipe
   and rec["bytes"] == 1050000123 and rec["proto"] == 1 and rec["start_s"] >= 0, rec)
ck("the record is private", stat.S_IMODE(os.stat(m.setup).st_mode) == 0o600
   and stat.S_IMODE(os.stat(m.sbx).st_mode) == stat.S_IMODE(os.stat(m.sbx + "/docker-config").st_mode) == 0o700)
ck("the build program is linked, no account is", os.readlink(m.sbx + "/docker-config/cli-plugins/docker-buildx")
   == os.path.join(m.home, "engine", "docker-buildx") and not os.path.exists(m.sbx + "/docker-config/config.json"))
ck("no work folder is left", sorted(os.listdir(m.sbx)) == sorted(
    x for x in os.listdir(m.sbx) if x in ("docker-config", "setup.json", "run")), os.listdir(m.sbx))
ck("the plugin is linked to this copy", os.path.islink(m.link) and os.readlink(m.link) == tree + "/hermes-plugins/sandbox-computer")
ck("and switched on beside the others", re.search(r"enabled:\n\s+- tool-budget\n\s+- sandbox-computer", m.config()), m.config())
HAND = "  launchctl kickstart -k gui/$(id -u)/"
ck("the restart is printed, not done, and the page needs none", HAND + "com.hermes.serve\n" in m.out
   and "You can use it on the Agent page now. For the agent to be able to ask for it," in m.out)
ck("without the Telegram gateway its line would only be an error, so it is not there", "ai.hermes.gateway" not in m.out)
ck("the result of the self-test is shown in words", "  ok nothing is reachable directly" in m.out and '{"ok"' not in m.out)
ck("the image stays", m.left() == [A_ID])

was, n = m.snapshot(), len(m.calls())
ck("status: says how it stands", m.run("status") == 0 and all(x in m.out for x in (
    "Set up today, 1050 MB on disk", A_ID, "OrbStack: running.", "None is running.", "The agent's tool: on.")), m.out)
ck("status changes nothing", untouched(m, was) and {tuple(w[:2]) if w[0] == "image" else w[0] for w in m.words()[n:]}
   <= {("image", "inspect"), "ps"}, m.words()[n:])
m.write(os.path.join(m.tree, "tools", "sandbox", "NOTICE.md"), "other")
ck("status: a newer recipe", m.run("status") == 0 and "newer recipe" in m.out, m.out)
m.images()
ck("status: the image is gone", m.run("status") == 0 and "Its image is gone" in m.out, m.out)
m.images(A_ID)
ENGINE_WAS, m.sock = m.sock, os.path.join(TOP, "nobody")
n = len(m.calls())
ck("status: OrbStack is off, docker is not run", m.run("status") == 0 and "OrbStack: not running." in m.out and len(m.calls()) == n, m.out)
m.sock = ENGINE_WAS

# a second setup
m.plan(id=B_ID)
n = len(m.calls())
os.makedirs(os.path.join(m.home, "Library", "LaunchAgents"))
m.write(os.path.join(m.home, "Library", "LaunchAgents", "ai.hermes.gateway.plist"), "")
rc = m.run("setup", typed="yes")
ck("with the Telegram gateway there are two lines", all(HAND + x + "\n" in m.out for x in ("com.hermes.serve", "ai.hermes.gateway")), m.out[-500:])
gone = [w for w in m.words()[n:] if w[:2] == ["image", "rm"]]
ck("again with another image: the old one goes, by its ID", rc == 0 and gone == [["image", "rm", A_ID]] and m.left() == [B_ID]
   and m.record()["image"] == B_ID, (rc, gone, m.left(), m.out[-300:]))
ck("the plugin is not listed twice", m.config().count("sandbox-computer") == 1)
n = len(m.calls())
ck("again with the same image: it stays", m.run("setup", typed="yes") == 0 and m.left() == [B_ID]
   and not [w for w in m.words()[n:] if w[:2] == ["image", "rm"]], m.left())

# ================================================================ E. it fails
print("E. it fails")
m = Mac()
m.plan(build=1)
cfg = m.config()
ck("the build fails: says so", m.run("setup", typed="yes") == 1 and "The build did not finish" in m.out and "WRONG CHECKSUM" in m.out)
ck("no record, no plugin, no work folder", m.record() is None and not os.path.lexists(m.link) and m.config() == cfg
   and os.listdir(m.sbx) == ["docker-config"], os.listdir(m.sbx))
m = Mac()
m.plan(noid=True)
ck("a build without an ID: no record", m.run("setup", typed="yes") == 1 and "gave no image" in m.out and m.record() is None
   and not os.path.lexists(m.link))
m = Mac()
m.plan(touch=os.path.join(m.tree, "tools", "sandbox", "app", "gate.py"))
ck("the recipe changed meanwhile: no record, the image goes", m.run("setup", typed="yes") == 1
   and "changed during the build" in m.out and m.record() is None and m.left() == [], (m.out[-300:], m.left()))

BAD = {"exec": [{"reply": {"ok": False, "err": "slow", "look": False}}]}
m = Mac()
cfg = m.config()
fake.plan(m.home, BAD)
rc = m.run("setup", typed="yes")
ck("the self-test fails: says which part", rc == 1 and "  FAILED " in m.out and "The self-test failed" in m.out, m.out[-600:])
ck("no record, plugin not linked and not enabled", m.record() is None and not os.path.lexists(m.link) and m.config() == cfg)
ck("the new image does not stay behind", m.left() == [], m.left())
ck("and nothing is printed about restarts", "launchctl" not in m.out)

m = Mac()
ck("(set up once)", m.run("setup", typed="yes") == 0)
first = m.record()
m.plan(id=B_ID, build=1)
ck("a later build that fails leaves the earlier setup alone", m.run("setup", typed="yes") == 1 and m.record() == first and m.left() == [A_ID])
m.plan(id=B_ID)
ck("so does an answer that is not yes", m.run("setup", typed="n") == 1 and m.record() == first and m.left() == [A_ID])
fake.plan(m.home, BAD)
ck("a later self-test that fails switches all of it off", m.run("setup", typed="yes") == 1 and m.record() is None and m.left() == [],
   (m.record(), m.left()))
m = Mac()
ck("(set up once)", m.run("setup", typed="yes") == 0)
fake.plan(m.home, BAD)
ck("the same image fails its test this time: off, no wrong word about it", m.run("setup", typed="yes") == 1 and m.record() is None
   and m.left() == [] and "still in OrbStack" not in m.out, (m.left(), m.out[-300:]))

m = Mac(config="plugins: {enabled: [tool-budget]}\n")
ck("Hermes' settings cannot be edited: the record stays, and it says so", m.run("setup", typed="yes") == 0 and m.record()
   and "could not be switched on" in m.out and m.config() == "plugins: {enabled: [tool-budget]}\n" and "launchctl" not in m.out, m.out[-500:])
m = Mac()
os.makedirs(m.link)
m.write(m.link + "/mine", "x")
rc = m.run("setup", typed="yes")
old = os.path.join(os.path.dirname(os.path.dirname(m.link)), "plugins-old")
aside = [x for x in os.listdir(old) if x.startswith("sandbox-computer.old-")]
ck("a real folder in the plugin's place is moved, not deleted", rc == 0 and os.path.islink(m.link) and len(aside) == 1
   and os.path.isfile(os.path.join(old, aside[0], "mine"))
   and os.listdir(os.path.dirname(m.link)) == ["sandbox-computer"], aside)

# ================================================================ F. it is removed
print("F. it is removed")
m = Mac()
ck("(set up once)", m.run("setup", typed="yes") == 0)
m.images(A_ID, B_ID)
os.symlink("/nowhere", os.path.join(m.hermes, "plugins", "tool-budget"))
was, n, cfg = m.snapshot(), len(m.calls()), m.config()
ck("no yes: nothing changes", m.run("remove", typed="no") == 1 and "Nothing was changed." in m.out and untouched(m, was)
   and {tuple(w[:2]) if w[0] == "image" else w[0] for w in m.words()[n:]} <= {("image", "inspect"), "ps"}, m.out)
ck("it says what goes", all(x in m.out for x in (A_ID, m.sbx, m.link)) and "running now" not in m.out, m.out)
m.plan(busy=True)
ck("the image is in use: stops, and the record stays", m.run("remove", typed="yes") == 1 and "could not be removed" in m.out
   and untouched(m, was), m.out)
m.plan()
keep = m.sock
m.sock = os.path.join(TOP, "nobody")
n = len(m.calls())
ck("OrbStack is off: stops, or the image would be lost sight of", m.run("remove", typed="yes") == 1 and "Never" in m.out
   and untouched(m, was) and len(m.calls()) == n, m.out)
m.sock = keep
n = len(m.calls())
rc = m.run("remove", typed="yes")
ck("yes: the image by its ID, no other", rc == 0 and m.left() == [B_ID] and [w for w in m.words()[n:] if w[0] == "image" and w[1] != "inspect"]
   == [["image", "rm", A_ID]] and all(w[-1] == A_ID for w in m.words()[n:] if w[0] == "image"), (rc, m.words()[n:], m.out))
ck("the folder and the link are gone", not os.path.lexists(m.sbx) and not os.path.lexists(m.link))
ck("other plugins and Hermes' settings stay", os.path.islink(os.path.join(m.hermes, "plugins", "tool-budget")) and m.config() == cfg)
ck("it says what stays", "build cache" in m.out and "list of plugins" in m.out)
ck("once more: nothing to remove", m.run("remove", typed="yes") == 0 and "nothing to remove" in m.out, m.out)
ck("status after it", m.run("status") == 0 and "Not set up." in m.out and "The agent's tool: off." in m.out, m.out)

# the record is a file: somebody wrote the ID of another image into it
NOT_OURS = "sha256:" + "7" * 64
for word in ("remove", "setup", "a self-test that fails"):
    m = Mac()
    ck("(set up once)", m.run("setup", typed="yes") == 0)
    m.write(m.setup, json.dumps(dict(m.record(), image=NOT_OURS)))
    m.images(A_ID, theirs=[NOT_OURS])
    if word[0] == "a":
        fake.plan(m.home, BAD)
    n = len(m.calls())
    rc = m.run("remove" if word == "remove" else "setup", typed="yes")
    ck("%s: an image without our label stays" % word, NOT_OURS in m.left() and rc == (word[0] == "a")
       and not [w for w in m.words()[n:] if w == ["image", "rm", NOT_OURS]], (rc, m.left(), m.out[-300:]))
    ck("%s: and it is said" % word, word[0] == "a" or "stays: " + NOT_OURS in m.out, m.out[-600:])
    ck("%s: the rest is done" % word, os.path.lexists(m.sbx + "/setup.json") == (word == "setup")
       and (word == "setup" and m.record()["image"] == A_ID or not os.path.lexists(m.setup)), m.out[-300:])

m = Mac()
ck("(set up once)", m.run("setup", typed="yes") == 0)
MINE, OTHER, THEIRS = "c" * 64, "d" * 64, "e" * 64
OWN = hashlib.sha256(os.path.realpath(os.path.join(m.hermes, "dashboard")).encode()).hexdigest()[:12]


def told(cid, name, own):
    return {"out": json.dumps({"Id": cid, "Name": name, "Config": {"Labels": {
        "hermes.sandbox": "1", "hermes.sandbox.data": own, "hermes.sandbox.session": "0" * 12}}}) + "\n"}


# docker names three: ours, one that only carries our label, one of another Hermes
three = {"out": "%s\n%s\n%s\n" % (MINE, OTHER, THEIRS)}
fake.plan(m.home, {"ps": [three, three, {"out": ""}], "inspect": [
    told(MINE, "/hermes-sbx", OWN), told(OTHER, "/somebody-else", OWN), told(THEIRS, "/hermes-sbx", "0" * 12)]})
n = len(m.calls())
rc = m.run("remove", typed="yes")
killed = [w for w in m.words()[n:] if w[0] in ("rm", "kill")]
ck("one is running: it is named, and only ours goes, by its ID", rc == 0 and "running now" in m.out
   and killed == [["rm", "-f", "-v", MINE]], (rc, killed, m.out))
m = Mac()
ck("(set up once)", m.run("setup", typed="yes") == 0)
m.images()
ck("the image is gone already: the rest goes too", m.run("remove", typed="yes") == 0 and not os.path.lexists(m.sbx), m.out)
m = Mac()
os.makedirs(m.link)
os.makedirs(m.sbx)
m.sock = os.path.join(TOP, "nobody")
ck("a half setup without an image needs no OrbStack; a folder of the owner stays", m.run("remove", typed="yes") == 0
   and not os.path.lexists(m.sbx) and os.path.isdir(m.link) and not m.calls(), m.out)

# ================================================================ G. never
print("G. never, in any of these runs")
macs = list({id(x): x for x in ALL}.values())
every = [w for x in macs for w in x.words()]
ck("%d docker calls, no prune, volume, network, system, pull, login or tag" % len(every), len(every) > 100 and not [
    w for w in every if w[0] in ("volume", "network", "system", "builder", "pull", "push", "login", "tag", "stop", "start", "rmi", "container")
    or "prune" in w[:3]])
ck("images are removed only by an ID, never by force", all(len(w) == 3 and re.fullmatch(r"sha256:[0-9a-f]{64}", w[2])
                                                           for w in every if w[:2] == ["image", "rm"]))
ck("containers are never touched by a name", all(re.fullmatch(r"[0-9a-f]{64}", w[-1]) for w in every if w[0] in ("rm", "kill", "exec", "inspect")
                                                 and w[-1] and not w[0] == "exec"))
ck("no restart, no sudo, nothing opened, no download beside docker", not [x.home for x in macs if os.path.exists(x.home + "/forbidden")])
code = "\n".join(x for x in SH.split("\n") if not x.lstrip().startswith("#"))
ck("the script holds no such word either", not re.search(r"prune|\bsudo -|osascript|curl |/dev/tty|security ", code))
ck("it is there to be run", os.access(os.path.join(REPO, "tools", "sandbox.sh"), os.X_OK)
   and os.access(os.path.join(REPO, "tools", "sandbox", "app", "chromium.sh"), os.X_OK))
p = subprocess.run(["/bin/bash", "-n", os.path.join(REPO, "tools", "sandbox.sh")], capture_output=True, text=True, timeout=20)
ck("and correct for the bash of macOS", p.returncode == 0, p.stderr)

print("TESTS %d passed %d failed" % tuple(N))
sys.exit(1 if N[1] else 0)
