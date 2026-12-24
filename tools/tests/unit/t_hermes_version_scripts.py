#!/usr/bin/env python3
"""install.sh, update.sh and install-services.sh, run for real on a wrong, an
unreadable and a missing Hermes Agent, without a model environment, and on a Mac
that is already up to date.

BEFORE: install.sh took any `hermes` it found and, with none, printed the link
that installs the newest one (on which new chats fail). update.sh swapped the
code whatever was installed. The model environment was offered as an extra with
"no" as the default, so a new Mac ended without anything a model can run in and
nothing said so. `./update.sh --rebuild-app`, which the update itself tells the
owner to run afterwards, answered "already up to date" and built nothing.
install-services.sh took any python3, Apple's 3.9 included.

The scripts are the real ones, under /bin/bash (3.2), in scratch checkouts with
a scratch HOME. launchctl, pgrep, sleep, curl, gh, uname, sw_vers, xcode-select,
swiftc and hermes are stubs (hermes in the layout its own installer leaves); the
environment script (but for section 4b) and app/build-app.sh are stand-ins that
only leave a mark. The update.sh people have today is the published 1.4.0 text,
kept as a fixture because CI checkouts carry no tags. Nothing is downloaded or
installed.
"""
import hashlib
import json
import os
import pty
import re
import select
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import traceback

_HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get("HERMES_REPO") or os.path.dirname(os.path.dirname(os.path.dirname(_HERE)))
TMP = os.path.realpath(tempfile.mkdtemp(prefix="hermes-gate-"))
FAILS, PASSES = [], [0]
SHA = "a93c65b01ea392e179cf872e182bd01a2b65c0c15f17833e9f9569033ef10e07"
OLD_UPDATE = os.path.join(_HERE, "fixtures", "update_v1.4.0.sh")
UPSTREAM = "hermes-agent.nousresearch.com/install.sh"
LINE = "Hermes Agent v%s (2026.7.1) · upstream 7c1a029a"
BIG, SMALL = "mlx-community/Qwen3.8-27B-4bit", "mlx-community/Qwen3.5-4B-4bit"
PICK = "Before the first chat, pick a model (step 3)."


def check(name, cond, extra=""):
    if cond:
        PASSES[0] += 1
        print("  ok   %s" % name)
    else:
        FAILS.append(name)
        print("  FAIL %s\n    | %s" % (name, str(extra)[-3000:].replace("\n", "\n    | ")))


def write(path, text, mode=None):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    if mode:
        os.chmod(path, mode)


def read(path):
    try:
        with open(path, encoding="utf-8") as f:
            return f.read()
    except OSError:
        return ""


# launchctl: bg.running is the pid line a running background lane shows; a
# bootout of it takes that away, as the real one does
SHIMS = {
    "launchctl": '#!/bin/bash\nprintf "%s\\n" "$*" >> "$FX/launchctl.calls"\n'
                 'case "$1 $2" in\n'
                 '  "print "*/com.hermes.mlx-bg) [ -e "$FX/bg.running" ] || exit 113\n'
                 '     printf "x = {\\n\\tstate = running\\n\\tpid = 4711\\n}\\n"; exit 0;;\n'
                 '  "bootout "*/com.hermes.mlx-bg) rm -f "$FX/bg.running";;\n'
                 '  "print "*) exit 113;;\nesac\nexit 0\n',
    "pgrep": "#!/bin/sh\nexit 1\n", "gh": "#!/bin/sh\nexit 1\n", "sleep": "#!/bin/sh\nexit 0\n",
    "uname": '#!/bin/sh\n[ "$1" = "-m" ] && { echo arm64; exit 0; }\nexec /usr/bin/uname "$@"\n',
    "sw_vers": "#!/bin/sh\necho 15.5\n", "xcode-select": "#!/bin/sh\necho /stub\n", "swiftc": "#!/bin/sh\nexit 0\n",
    "python3": '#!/bin/sh\nexec "%s" "$@"\n' % sys.executable,
    # the release API and its files, from $FX/web; anything else is no network
    "curl": '#!/bin/bash\nout=""; url=""\nwhile [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift;; '
            'https://*) url="$1";; esac; shift; done\n'
            'printf "%s\\n" "$url" >> "$FX/curl.calls"\nf="$FX/web/${url##*/}"\n'
            '[ -f "$f" ] || exit 22\nif [ -n "$out" ]; then cp "$f" "$out"; else cat "$f"; fi\n',
}
SHIM = os.path.join(TMP, "shim")
for _n, _b in SHIMS.items():
    write(os.path.join(SHIM, _n), _b, 0o755)

GIT_ENV = {"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.invalid", "GIT_COMMITTER_NAME": "t",
           "GIT_COMMITTER_EMAIL": "t@example.invalid", "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_NOSYSTEM": "1"}
FILES = ("install.sh", "update.sh", "install-services.sh", "config.yaml", "env.example",
         "mlx-server.sh", "mlx-server-bg.sh", "mlx-vlm-launch.py", "dashboard/hermes_version.py",
         "dashboard/doctor.py")


def tree(dst, version="1.4.0"):
    """The part of a checkout the scripts touch, with the two scripts that would
    download or build replaced by a mark."""
    for f in FILES:
        os.makedirs(os.path.dirname(os.path.join(dst, f)), exist_ok=True)
        shutil.copy2(os.path.join(REPO, f), os.path.join(dst, f))
    shutil.copytree(os.path.join(REPO, "hermes-plugins"), os.path.join(dst, "hermes-plugins"),
                    ignore=shutil.ignore_patterns("__pycache__", "*.pyc"), dirs_exist_ok=True)
    write(os.path.join(dst, "install-mlx-vlm-venv.sh"),
          '#!/bin/bash\necho ran >> "$FX/venv.ran"\n[ -e "$FX/venv.fails" ] && exit 1\n'
          'mkdir -p "$HOME/.hermes/mlx-vlm-venv/lib/python3.12/site-packages/mlx_vlm-0.6.14.dist-info"\n'
          'echo ok > "$HOME/.hermes/mlx-vlm-venv/.hermes-ready"\n', 0o755)
    write(os.path.join(dst, "app", "build-app.sh"),
          '#!/bin/bash\necho ran >> "$FX/app.ran"\n[ ! -e "$FX/app.fails" ]\n', 0o755)
    write(os.path.join(dst, "app", "build-dictation.sh"), "#!/bin/bash\nexit 0\n", 0o755)
    write(os.path.join(dst, "VERSION"), version + "\n")
    # rsync leaves a file of the same size and second alone
    os.utime(os.path.join(dst, "VERSION"), (1.7e9 + int(version.split(".")[1]),) * 2)


class Mac:
    """A scratch HOME, what the stubs saw, and a checkout."""

    def __init__(self, name):
        self.root = os.path.join(TMP, name)
        self.home, self.fx = os.path.join(self.root, "home"), os.path.join(self.root, "fx")
        self.at = os.path.join(self.root, "install")
        os.makedirs(self.home)
        os.makedirs(self.fx)

    def hermes(self, printed, rc=0):
        """As Hermes' installer leaves it: ~/.local/bin/hermes execs
        ~/.hermes/hermes-agent/venv/bin/hermes, beside hermes_cli/__init__.py.
        And what an old `pip install --user` left, which nothing starts."""
        at = os.path.join(self.home, ".hermes", "hermes-agent")
        number = re.search(r"v(\d[\d.]+)", printed)
        python = os.path.join(at, "venv", "bin", "python3")     # a Python script, run by its environment
        os.makedirs(os.path.join(at, "venv", "lib", "python3.11", "site-packages"), exist_ok=True)
        write(os.path.join(at, "venv", "pyvenv.cfg"), "home = %s\n" % os.path.dirname(sys.executable))
        write(os.path.join(at, "venv", "bin", "hermes"), "#!%s\nimport sys\nif True:\n    print(%r)\n    sys.exit(%d)\n"
              "from hermes_cli.main import main\nsys.exit(main())\n" % (python, printed, rc), 0o755)
        if not os.path.lexists(python):
            os.symlink(sys.executable, python)
        write(os.path.join(at, "hermes_cli", "__init__.py"),
              '__version__ = "%s"\n' % number.group(1) if number else "")
        write(os.path.join(self.home, ".local/lib/python3.11/site-packages/hermes_cli/__init__.py"),
              '__version__ = "0.12.0"\n')
        write(os.path.join(self.home, ".local", "bin", "hermes"),
              '#!/usr/bin/env bash\nunset PYTHONPATH\nunset PYTHONHOME\nexec "%s/venv/bin/hermes" "$@"\n' % at, 0o755)
        return self

    def model(self, name=BIG, active=False, backend="mlx_vlm"):
        """A model that is downloaded, as mlx-vlm-launch.py --local-ready looks
        for it, and what the dashboard writes when one is switched to."""
        hub = os.path.join(self.home, ".cache/huggingface/hub", "models--" + name.replace("/", "--"))
        for f, text in (("config.json", "{}"), ("tokenizer_config.json", "{}"), ("tokenizer.json", "{}"),
                        ("model.safetensors", "")):
            write(os.path.join(hub, "snapshots", "a1", f), text)
        dash = os.path.join(self.home, ".hermes", "dashboard")
        if active:
            write(os.path.join(dash, "active-model"), name)
        if backend:
            write(os.path.join(dash, "server-backend"), json.dumps({"backend": backend, "model": name}))
        return self

    def env(self, path=None, **extra):
        env = {k: v for k, v in os.environ.items()
               if not k.startswith(("HERMES_UPD", "HERMES_MODEL", "HERMES_VERSION")) and "TOKEN" not in k}
        env.update(GIT_ENV)
        env.update(HOME=self.home, FX=self.fx, TMPDIR=self.root,
                   PATH=path or ":".join([SHIM, "/usr/bin", "/bin", "/usr/sbin", "/sbin"]))
        env.update(extra)
        return env

    def run(self, script, *args, **kw):
        p = subprocess.run(["/bin/bash", os.path.join(self.at, script)] + list(args), env=self.env(**kw),
                           stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                           text=True, timeout=240, cwd=self.root)
        return p.returncode, p.stdout

    def typed(self, script, answer, *args):
        """The same in a terminal, answering its one question."""
        pid, fd = pty.fork()
        if pid == 0:
            try:
                os.execve("/bin/bash", ["/bin/bash", os.path.join(self.at, script)] + list(args), self.env())
            finally:
                os._exit(127)
        out, sent, end = b"", False, time.time() + 240
        while time.time() < end:
            if fd in select.select([fd], [], [], 1)[0]:
                try:
                    part = os.read(fd, 65536)
                except OSError:
                    break
                if not part:
                    break
                out += part
                if not sent and b"Install it now?" in out:
                    os.write(fd, answer)
                    sent = True
        os.close(fd)
        return os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]), out.decode("utf-8", "replace").replace("\r\n", "\n")

    def files(self):
        return sorted(os.path.relpath(os.path.join(d, f), self.home) for d, _, fs in os.walk(self.home) for f in fs)

    def ran(self, what):
        return os.path.exists(os.path.join(self.fx, what))

    def calls(self):
        return read(os.path.join(self.fx, "launchctl.calls"))

    def result(self):
        try:
            return json.loads(read(os.path.join(self.home, ".hermes/dashboard/update-state.json")))["last_result"]
        except (ValueError, KeyError):
            return {}


def fresh(name):
    m = Mac(name)
    tree(m.at)
    return m


# the model block of the config.yaml Hermes' own installer writes
THEIRS = """model:
  # the model to use
  default: "anthropic/claude-opus-4.6"
  provider: "auto"
  base_url: "https://openrouter.ai/api/v1"
"""


def steps_shown(out):
    """The way to 0.18, whole: the pinned commands with the checksum."""
    return (SHA in out and "--branch v2026.7.1 --commit 19d4174454624a1ca91bc47b8f2a7ae8c3b4b5d3" in out
            and "shasum -a 256 -c" in out and "Do not run `hermes update`" in out and UPSTREAM not in out)


def installer():
    print("\n1. install.sh: another version stops it before anything is changed")
    for name, args in (("a run", ()), ("--dry-run", ("--dry-run",))):
        m = fresh("newer" + str(len(args))).hermes(LINE % "1.1.0")
        write(os.path.join(m.home, ".hermes/config.yaml"), THEIRS)
        write(os.path.join(m.home, ".hermes/state.db"), "")
        before = m.files()
        rc, out = m.run("install.sh", *args)
        check("%s: refused, and the home is as it was" % name,
              rc == 1 and m.files() == before and m.calls() == "" and not m.ran("venv.ran"),
              (rc, m.files(), out))
        check("...with the reason in one sentence", bool(re.search(
            r"✗ .*Hermes Agent 1\.1\.0.*tested with 0\.18.*new chats fail", out)), out)
        check("...and the way back to 0.18, checksum included", steps_shown(out)
              and "mv ~/.hermes/hermes-agent " in out and "Nothing has been changed" in out, out)
        at = [out.find("      " + w) for w in ("~/.local/bin/hermes gateway stop", "./install-services.sh --uninstall",
              "mv ~/.hermes/hermes-agent ~/.hermes/state.db* ~/.hermes/config.yaml ", "cp config.yaml ~/.hermes/config.yaml",
              "bash hermes-0.18-install.sh", "./install.sh\n", "~/.local/bin/hermes gateway install")]
        check("...in the order that works for somebody with Telegram and with Hermes' own config.yaml",
              -1 not in at and at == sorted(at), (at, out))
    m = fresh("again").hermes(LINE % "1.1.0")
    write(os.path.join(m.home, ".hermes/dashboard/settings.json"), "{}")
    check("a Mac that is already set up is refused too", m.run("install.sh")[0] == 1
          and not os.path.exists(os.path.join(m.home, ".hermes/logs")), m.files())

    print("\n2. install.sh: a version nobody can read")
    m = fresh("odd").hermes("Hermes (development build)")
    before = m.files()
    rc, out = m.run("install.sh")
    check("a new Mac: not counted as good, nothing changed", rc == 1 and "Could not tell" in out
          and m.files() == before and steps_shown(out), (rc, out))
    m = fresh("odd-old").hermes("Hermes (development build)")
    write(os.path.join(m.home, ".hermes/dashboard/settings.json"), "{}")
    rc, out = m.run("install.sh")
    check("a Mac that is set up: said, and it goes on", rc == 3 and "! Could not tell" in out
          and "already set up here" in out and "bootstrap" in m.calls(), (rc, out))

    print("\n3. install.sh: no Hermes")
    m = fresh("none")
    rc, out = m.run("install.sh", "--dry-run")
    check("--dry-run shows the steps and changes nothing", rc == 0 and steps_shown(out) and m.files() == [], (rc, out))
    rc, out = m.run("install.sh")
    check("a run sets up the rest (its config.yaml has to be there before Hermes comes)", rc == 3
          and ".hermes/config.yaml" in m.files() and "bootstrap" in m.calls(), (rc, out))
    check("...prints the pinned steps, not the link to the newest version", steps_shown(out)
          and "mv ~/.hermes/hermes-agent" not in out, out)
    check("...and ends with what is missing", out.rstrip().endswith('The steps are above, under "Hermes Agent CLI".')
          and "chat does not work yet" in out and "Done." not in out, out[-500:])
    check("--help says what the exit codes mean", "3 when it ran to the end" in m.run("install.sh", "--help")[1])
    m.hermes(LINE % "0.18.0")
    shutil.move(os.path.join(m.home, ".hermes/hermes-agent"), os.path.join(m.home, "away"))
    rc, out = m.run("install.sh")
    check("the small script is there, the agent behind it is gone: the same", rc == 3 and steps_shown(out)
          and "the program it starts is gone" in out and "chat does not work yet" in out, (rc, out))
    m = fresh("elsewhere")
    there = os.path.join(m.root, "other bin", "hermes")
    write(there, "#!/bin/sh\necho '%s'\n" % (LINE % "0.18.0"), 0o755)
    rc, out = m.run("install.sh", path=os.path.dirname(there) + ":" + m.env()["PATH"])
    check("one that is only elsewhere on PATH: said, with the link to make", rc == 3
          and "ln -s '%s' ~/.local/bin/hermes" % there in out and "not where this app starts it" in out
          and SHA not in out, (rc, out))
    check("...and nowhere that it is not installed", "not installed" not in out.split("Data directory")[0]
          and "CLI is not installed" not in out and "Hermes Agent is not installed" not in out, out)

    m = fresh("engine")
    there = os.path.join(m.root, "js", "hermes")
    write(there, "#!/bin/sh\necho 'hermes 1.10.0+abc'\n", 0o755)
    rc, out = m.run("install.sh", path=os.path.dirname(there) + ":" + m.env()["PATH"])
    check("a program of another maker called hermes: not taken for it, the steps install Hermes Agent", rc == 3
          and there not in out and "1.10.0" not in out and "ln -s" not in out and steps_shown(out)
          and "Hermes Agent is not installed" in out, (rc, out))

    print("\n3b. install.sh: a config.yaml that was here before")
    m = fresh("theirs").hermes(LINE % "0.18.0")
    write(os.path.join(m.home, ".hermes/config.yaml"), THEIRS)
    rc, out = m.run("install.sh", "--mlx-venv")
    tail = out[out.rfind("Troubles:"):]
    ours = read(os.path.join(REPO, "config.yaml"))
    lines = re.findall(r"(?m)^        (\w+: \S+)$", tail)
    check("Hermes' own is kept, and not called done: the three lines it needs", rc == 3 and "Done." not in out
          and "Not finished: ~/.hermes/config.yaml does not use the model on this Mac." in tail
          and [l.split(":")[0] for l in lines] == ["default", "provider", "base_url"]
          and all("\n  " + l in ours for l in lines) and THEIRS in read(os.path.join(m.home, ".hermes/config.yaml")),
          (rc, lines, tail))
    m = fresh("theirs-none")
    write(os.path.join(m.home, ".hermes/config.yaml"), THEIRS)
    rc, out = m.run("install.sh")
    check("...and with no Hermes yet it does not say the agent will use this Mac's model", rc == 3
          and "already points at" not in out and "is kept" in out, out)
    os.unlink(os.path.join(m.home, ".hermes/config.yaml"))
    rc, out = m.run("install.sh")
    check("the file moved away: ours is put there", "already points at" in out and "does not use" not in out
          and "Not finished: ~/.hermes/config.yaml" not in out, out)

    print("\n4. install.sh: the environment the models run in")
    m = fresh("dry").hermes(LINE % "0.18.0")
    rc, out = m.run("install.sh", "--dry-run")
    check("--dry-run: called needed, with what is downloaded and how big", rc == 0 and "(needed)" in out
          and "optional" not in out.lower().split("model environment")[1].split("==>")[0]
          and all(w in out for w in ("mlx-vlm 0.6.14", "PyPI", "a few hundred MB", "2 to 17 GB"))
          and not m.ran("venv.ran"), out)
    pins = read(os.path.join(REPO, "install-mlx-vlm-venv.sh"))
    check("...and that is the version the script installs", "MLX_VLM_VERSION:-0.6.14}" in pins)
    end = "Not finished: the environment the models run in is not ready."
    for name, args, fails, runs, missing in (
            ("without a terminal it is not installed, and the end says so", (), False, False, True),
            ("--no-mlx-venv: the same", ("--no-mlx-venv",), False, False, True),
            ("--mlx-venv installs it, and the end has no warning", ("--mlx-venv",), False, True, False),
            ("an install that fails is not called done", ("--mlx-venv",), True, True, True)):
        m = fresh("venv%d%d%d" % (len(args), fails, runs)).hermes(LINE % "0.18.0").model()
        if fails:
            write(os.path.join(m.fx, "venv.fails"), "")
        rc, out = m.run("install.sh", *args)
        tail = out[out.rfind("Troubles:"):]
        check(name, rc == (3 if missing else 0) and ("Done." in out) != missing
              and m.ran("venv.ran") == runs and (end in tail) == missing
              and ("./install-mlx-vlm-venv.sh" in tail) == missing, (rc, m.ran("venv.ran"), tail))
    for name, answer, runs in (("Return means yes", b"\n", True), ("y", b"y\n", True), ("n is respected", b"n\n", False),
                               ("end of input is not a yes", b"\x04", False)):
        m = fresh("tty%d%s" % (runs, answer.hex())).hermes(LINE % "0.18.0").model()
        rc, out = m.typed("install.sh", answer)
        check("asked in a terminal, [Y/n]: " + name, rc == (0 if runs else 3) and "Install it now? [Y/n]" in out
              and m.ran("venv.ran") == runs and (end in out) == (not runs), (rc, m.ran("venv.ran"), out[-1500:]))
    m = fresh("half").hermes(LINE % "0.18.0")
    os.makedirs(os.path.join(m.home, ".hermes/mlx-vlm-venv/bin"))
    check("a folder a broken-off install left does not count as installed", end in m.run("install.sh")[1])
    m.run("install.sh", "--mlx-venv")
    os.unlink(os.path.join(m.fx, "venv.ran"))
    rc, out = m.run("install.sh", "--mlx-venv")
    check("...a finished one does, and is not installed twice", "already installed" in out and not m.ran("venv.ran")
          and end not in out, out)

    ending()
    first_launch()

    print("\n4b. the real environment script, with a stand-in for Python and pip")
    m = fresh("mark").hermes(LINE % "0.18.0")
    shutil.copy2(os.path.join(REPO, "install-mlx-vlm-venv.sh"), m.at)
    base = os.path.join(m.root, "python-to-be")
    # `python -m venv DIR`: pip leaves mlx-vlm there, and the import works or not
    write(base, '#!/bin/bash\nmkdir -p "$3/bin" "$3/lib/python3.12/site-packages/mlx_vlm-0.6.14.dist-info"\n'
                'printf "#!/bin/sh\\nexit 0\\n" > "$3/bin/pip"\n'
                'printf "#!/bin/sh\\necho x >> \\"$FX/imported\\"\\n[ ! -e \\"$FX/import.fails\\" ]\\n" > "$3/bin/python"\n'
                'chmod +x "$3/bin/pip" "$3/bin/python"\n', 0o755)
    venv = os.path.join(m.home, ".hermes/mlx-vlm-venv")
    write(os.path.join(m.fx, "import.fails"), "")
    for n, args in (("mlx-vlm is in it but does not load: not finished", ("--mlx-venv",)), ("...nor at the next run", ())):
        rc, out = m.run("install.sh", *args, BASE_PY=base)
        check(n, rc == 3 and end in out and "already installed" not in out and os.path.isdir(venv)
              and not os.path.exists(venv + "/.hermes-ready"), (rc, out))
    os.unlink(os.path.join(m.fx, "import.fails"))
    rc, out = m.run("install.sh", BASE_PY=base)
    check("an environment from before the mark that does load is taken", rc == 0 and "already installed" in out
          and os.path.exists(venv + "/.hermes-ready"), (rc, out))
    os.unlink(os.path.join(m.fx, "imported"))
    rc, out = m.run("install.sh", BASE_PY=base)
    check("...and tried only once", rc == 0 and not m.ran("imported"), (rc, out))
    write(os.path.join(m.fx, "import.fails"), "")
    rc, out = m.run("install-mlx-vlm-venv.sh", BASE_PY=base)
    check("a later install that fails takes the mark away", rc != 0 and not os.path.exists(venv + "/.hermes-ready"), (rc, out))
    os.unlink(os.path.join(m.fx, "import.fails"))
    rc, out = m.run("install-mlx-vlm-venv.sh", BASE_PY=base)
    check("...and one that works puts it there", rc == 0 and os.path.exists(venv + "/.hermes-ready"), (rc, out))


def first_launch():
    print("\n4c. install.sh --app: the first launch")
    m = fresh("app-first").hermes(LINE % "0.18.0")
    out = re.sub(r"\s+", " ", m.run("install.sh", "--app", "--mlx-venv")[1])
    check("an app built here opens normally; only a downloaded one is blocked, and where to allow it", m.ran("app.ran")
          and "An app built on this Mac opens normally." in out and "Only one that was downloaded is blocked" in out
          and "System Settings › Privacy & Security › Open Anyway" in out and "ight-click" not in out
          and "cannot be verified" not in out, out)


def ending():
    print("\n4a. what install.sh says at its end is true")
    def end_of(m, *args, **kw):
        rc, out = m.run("install.sh", *(args or ("--mlx-venv",)), **kw)
        out = re.sub(r"\x1b\[\dm", "", out)
        at = out.find("\nDone.")
        return rc, out[at if at >= 0 else out.rfind("\nInstalled"):]
    m = fresh("end-new").hermes(LINE % "0.18.0")
    rc, out = end_of(m)
    check("a new Mac, all set up, no model yet: not \"Done.\", it says to pick one; nothing went wrong", rc == 0
          and out.startswith("\nInstalled. " + PICK) and "in the setup that opens there" in out
          and "Done." not in out and "Not finished" not in out, (rc, out))
    write(os.path.join(m.home, ".hermes/dashboard/onboarded"), "")
    out = end_of(m)[1]
    check("...where the setup was done or left, it says how to open it again", "Run setup again" in out
          and "that opens there" not in out, out)
    m.model()
    rc, out = end_of(m)
    check("the model is here: Done., with its name", rc == 0 and out.startswith("\nDone.") and BIG in out
          and "pick a model" not in out.lower() and "Not finished" not in out, (rc, out))
    os.unlink(os.path.join(m.home, ".cache/huggingface/hub/models--mlx-community--Qwen3.8-27B-4bit/snapshots/a1/model.safetensors"))
    check("...a download that broke off is not a model", PICK in end_of(m)[1])
    m.model()
    write(os.path.join(m.home, ".hermes/dashboard/agent-paused"), "")
    rc, out = end_of(m)
    check("the agent is paused: said, not Done.", rc == 0 and "The agent is paused" in out and "Done." not in out, (rc, out))
    os.unlink(os.path.join(m.home, ".hermes/dashboard/agent-paused"))
    os.unlink(os.path.join(m.home, ".hermes/dashboard/server-backend"))
    rc, out = end_of(m)
    check("no model was ever switched to: Done., mlx-server.sh uses the environment by itself", rc == 0
          and "\nDone." in out and "Thinking" not in out, (rc, out))
    # that is not only said: the real script, up to the start of the server
    write(os.path.join(m.home, ".hermes/mlx-vlm-venv/bin/python"), '#!/bin/bash\necho "STARTS $*"\n', 0o755)
    rc, out = m.run("mlx-server.sh", HERMES_MODEL_ALWAYS_ON="1")
    check("...which it does", rc == 0 and "STARTS " in out and "--mlx-lm" not in out and "--model " + BIG in out, (rc, out))
    os.unlink(os.path.join(m.home, ".hermes/mlx-vlm-venv/bin/python"))
    lm = os.path.join(m.root, "lm")
    write(os.path.join(lm, "mlx_lm", "__init__.py"), "")
    rc, out = end_of(m, PYTHONPATH=lm)
    check("...with an mlx-lm on this Mac the same", rc == 0 and "\nDone." in out, (rc, out))
    shutil.rmtree(os.path.join(m.home, ".hermes/mlx-vlm-venv"))
    whole = m.run("install.sh", "--no-mlx-venv", PYTHONPATH=lm)[1]
    check("a Mac that has run on mlx-lm alone: nowhere that no model can run", "no model can" not in whole
          and "Without it they start in the mlx-lm that is on this" in whole, whole)
    check("...one without it: that is said, and nothing about downloads", "Without it no model can run." in m.run(
        "install.sh", "--no-mlx-venv", "--dry-run")[1])
    rc, out = end_of(m, "--no-mlx-venv", PYTHONPATH=lm)
    check("...and without the environment it does not say that no model can run", rc == 3 and "is not ready" in out
          and "slower" in out and "no model can run" not in out, (rc, out))
    m = fresh("end-small").hermes(LINE % "0.18.0").model(SMALL, active=True)
    rc, out = end_of(m)
    want = "      ~/.local/bin/hermes config set model.default %s\n" % SMALL
    check("another model is chosen in the dashboard than config.yaml names: not Done., and the command", rc == 3
          and "Not finished: the agent would ask for a model that is not the one served here." in out
          and want in out and "Done." not in out, (rc, out))
    config = os.path.join(m.home, ".hermes/config.yaml")
    write(config, read(config).replace(BIG, SMALL))
    rc, out = end_of(m)
    check("...after it: Done.", rc == 0 and out.startswith("\nDone.") and SMALL in out, (rc, out))
    write(config, THEIRS)
    rc, out = end_of(m)
    check("...and the lines for a config.yaml of somebody else's name that model", rc == 3
          and "\n        default: %s\n" % SMALL in out and BIG not in out, (rc, out))
    write(config, "model: {default: x}\n")
    rc, out = end_of(m)
    check("a config.yaml it cannot read: could not be checked, not Done.", rc == 0 and "could not be checked" in out
          and "Done." not in out and "default: %s\n" % SMALL in out, (rc, out))
    m = fresh("end-nosvc").hermes(LINE % "0.18.0").model()
    rc, out = end_of(m, "--mlx-venv", "--no-services")
    check("--no-services on a new Mac: not Done., nothing runs yet", rc == 3 and "Done." not in out
          and "Not finished: the background services are not installed." in out and m.calls() == "", (rc, out))
    end_of(m)
    rc, out = end_of(m, "--no-services")
    check("...where they are installed: Done.", rc == 0 and out.startswith("\nDone."), (rc, out))
    m = fresh("end-fails").hermes(LINE % "0.18.0", rc=1).model()
    rc, out = end_of(m)
    check("0.18 by its files, its command fails: goes on, not Done.", rc == 0 and "Done." not in out
          and "--version` did not work" in out, (rc, out))
    m = fresh("end-odd").hermes("Hermes (dev)").model()
    write(os.path.join(m.home, ".hermes/dashboard/settings.json"), "{}")
    rc, out = end_of(m)
    check("a version nobody can read, on a Mac that is set up: not Done.", rc == 0 and "Done." not in out
          and "Could not tell which Hermes Agent" in out, (rc, out))
    m = fresh("end-always").hermes(LINE % "0.18.0").model()
    rc, out = end_of(m, HERMES_MODEL_ALWAYS_ON="1")
    check("always on: it does not say that the model waits for a chat", rc == 0 and "loaded all the time" in out
          and "when you chat" not in out, (rc, out))

    print("\n4aa. the whole way back from 1.1, step by step, with a small model chosen before")
    m = fresh("walk").hermes(LINE % "1.1.0").model(SMALL, active=True)
    data = os.path.join(m.home, ".hermes")
    write(os.path.join(data, "config.yaml"), THEIRS)
    write(os.path.join(data, "state.db"), "x")
    write(os.path.join(data, "dashboard/settings.json"), "{}")
    write(os.path.join(data, "mlx-vlm-venv/.hermes-ready"), "")
    rc, out = m.run("install.sh")
    lines = [l.strip() for l in out.splitlines() if l.startswith("      ") and l.strip()]
    done = []
    for c in lines[lines.index("~/.local/bin/hermes gateway stop"):lines.index("./install.sh") + 1]:
        if c.startswith(("curl ", "echo ")) or "gateway" in c:      # nothing to download or stop here
            continue
        if c.startswith("bash hermes-0.18-install.sh "):            # what it leaves
            m.hermes(LINE % "0.18.0")
            continue
        if " config set model.default " in c:                        # Hermes' own command
            name = c.split()[-1]
            write(os.path.join(data, "config.yaml"), re.sub(r"(?m)^  default: .*", "  default: " + name,
                                                            read(os.path.join(data, "config.yaml"))))
            done.append("set " + name)
            continue
        p = subprocess.run(["/bin/zsh", "-fc", c], cwd=m.at, env=m.env(), stdin=subprocess.DEVNULL,
                           stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        done.append((c, p.returncode))
        last = re.sub(r"\x1b\[\dm", "", p.stdout)
    check("every step works, the model is set, and the end is Done.", rc == 1 and "set " + SMALL in done
          and all(d[1] == 0 for d in done if isinstance(d, tuple)) and len(done) == 7 and "\nDone." in last and SMALL in last, (done, last))
    check("...and config.yaml asks for the model that is served", "\n  default: %s\n" % SMALL in read(
        os.path.join(data, "config.yaml")) and "127.0.0.1:8080" in read(os.path.join(data, "config.yaml")))


def python_lookup():
    print("\n5. one Python for install.sh and install-services.sh")
    cut = []
    for f in ("install.sh", "install-services.sh"):
        t = read(os.path.join(REPO, f))
        cut.append(t[t.index("# PYTHON-LOOKUP:"):t.index("# PYTHON-LOOKUP end")])
    check("the lookup is the same text in both", cut[0] == cut[1] and "(3,12)" in cut[0])

    old = os.path.join(TMP, "oldpy")           # python3 is Apple's 3.9: too old
    for n in SHIMS:
        write(os.path.join(old, n), SHIMS[n], 0o755)
    write(os.path.join(old, "python3"), "#!/bin/sh\nexit 1\n", 0o755)
    path = old + ":/usr/bin:/bin:/usr/sbin:/sbin"
    m = fresh("oldpy-svc").hermes(LINE % "0.18.0")
    before = m.files()
    rc, out = m.run("install-services.sh", path=path)
    check("install-services.sh: no Python 3.12, nothing changed", rc == 1 and "Python 3.12" in out
          and "Nothing has been changed" in out and m.files() == before and m.calls() == "", (rc, out))
    rc, out = m.run("install-services.sh", "--uninstall", path=path)
    check("...but --uninstall still works", rc == 0 and "Services removed" in out, (rc, out))
    write(os.path.join(old, "python3.13"), SHIMS["python3"], 0o755)
    rc, out = m.run("install-services.sh", path=path)
    plist = read(os.path.join(m.home, "Library/LaunchAgents/com.hermes.dashboard.plist"))
    check("a newer one under its own name is found and runs the dashboard", rc == 0
          and os.path.join(old, "python3.13") in plist, (rc, out, plist[:600]))

    print("\n6. install-services.sh and the Hermes version")
    for printed, said, part in ((LINE % "0.18.0", False, ""), (LINE % "1.1.0", True, "Hermes Agent 1.1.0"),
                                ("odd", True, "Could not tell"), (None, True, "not installed")):
        m = fresh("svc-" + re.sub(r"\W", "", part or "ok"))
        if printed:
            m.hermes(printed)
        rc, out = m.run("install-services.sh")
        check("%s: %s, and the services are installed" % (part or "0.18", "a warning" if said else "no word"),
              rc == 0 and ("WARNING" in out) == said and part in out and "bootstrap" in m.calls(), (rc, out))
    check("already checked by install.sh or update.sh: not said twice",
          "WARNING" not in m.run("install-services.sh", HERMES_VERSION_CHECKED="1")[1])


def git(*a, cwd=None):
    subprocess.run(["git"] + list(a), cwd=cwd, env=dict(os.environ, **GIT_ENV), check=True, capture_output=True)


def released(name, at="1.4.0", rule=None, published=False):
    """A git install of v<at> whose origin has v1.4.0 and v1.5.0. `rule` edits
    the 1.5.0 copy of hermes_version.py (None: as it is; "" : none). published:
    1.4.0 has the update.sh it was released with, and no hermes_version.py."""
    m = Mac(name)
    work = os.path.join(m.root, "work")
    os.makedirs(work)
    git("init", "-q", "-b", "main", cwd=work)
    for v in ("1.4.0", "1.5.0"):
        tree(work, v)
        f = os.path.join(work, "dashboard/hermes_version.py")
        if v == "1.4.0" and published:
            os.unlink(f)
            shutil.copyfile(OLD_UPDATE, os.path.join(work, "update.sh"))
        if v == "1.5.0" and rule == "":
            os.unlink(f)
        elif v == "1.5.0" and rule:
            write(f, read(f).replace('SUPPORTED = "0.18"', 'SUPPORTED = "%s"' % rule))
        git("add", "-A", cwd=work)
        git("commit", "-q", "-m", v, cwd=work)
        git("tag", "v" + v, cwd=work)
    git("clone", "-q", "--bare", work, os.path.join(m.root, "origin.git"))
    git("clone", "-q", os.path.join(m.root, "origin.git"), m.at)
    git("checkout", "-q", "v" + at, cwd=m.at)
    write(os.path.join(m.home, ".hermes/config.yaml"), "model:\n  default: m\n  base_url: http://127.0.0.1:8080/v1\n")
    return m


def version(m):
    return read(os.path.join(m.at, "VERSION")).strip()


def updater():
    print("\n7. update.sh: another version of Hermes")
    m = released("up-newer").hermes(LINE % "1.1.0")
    rc, out = m.run("update.sh", "--yes", "--dry-run")
    check("--dry-run says a real run would stop, and goes on showing the plan", rc == 0
          and "a real run would stop here" in out and "DRY RUN COMPLETE" in out, (rc, out))
    rc, out = m.run("update.sh", "--yes")
    check("said first, before the release is looked up", 0 <= out.find("WARNING: ") < out.find("fetching tags"), out)
    check("stopped before the code is swapped, nothing restarted", rc != 0 and version(m) == "1.4.0"
          and m.calls() == "", (rc, version(m), m.calls()))
    check("...with the way back", steps_shown(out) and "This update was not installed" in out, out)
    r = m.result()
    check("...and the dashboard's update card gets the reason", r.get("ok") is False
          and "Hermes Agent 1.1.0" in r.get("message", "") and "./install.sh" in r.get("message", ""), r)
    m = released("up-later", rule="1.1").hermes(LINE % "1.1.0")
    rc, out = m.run("update.sh", "--yes")
    check("a release that works with the newer Hermes is let in: its own rule counts",
          rc == 0 and version(m) == "1.5.0" and "CHAT DOES NOT WORK" not in out, (rc, out))
    m = released("up-dropped", rule="1.1").hermes(LINE % "0.18.0")
    rc, out = m.run("update.sh", "--yes")
    check("...and one that no longer works with 0.18 is not", rc != 0 and version(m) == "1.4.0", (rc, out))
    said = m.result().get("message", "")
    check("...which says the release needs another Hermes, and does not send anybody to this version's ./install.sh",
          "release you are installing needs another Hermes Agent" in said and "run ./update.sh where they say ./install.sh"
          in said and "./install.sh prints" not in said and "goes on working" in said and "gateway stop" in out, (said, out))
    m = released("up-norule", rule="").hermes(LINE % "1.1.0")
    rc, out = m.run("update.sh", "--yes")
    check("a release without the file: this one's rule counts", rc != 0 and version(m) == "1.4.0", (rc, out))
    m = released("up-main").hermes(LINE % "1.1.0")
    git("checkout", "-q", "-B", "main", "v1.4.0", cwd=m.at)
    rc, out = m.run("update.sh", "--yes", "--channel", "main")
    check("the main channel is held to it too", rc != 0 and version(m) == "1.4.0", (rc, out))

    print("\n7b. the main channel after the public history was started afresh")
    m = released("up-afresh", at="1.5.0").hermes(LINE % "0.18.0")
    git("checkout", "-q", "-B", "main", "v1.4.0", cwd=m.at)
    work = os.path.join(m.root, "work")
    git("checkout", "-q", "--orphan", "afresh", cwd=work)
    tree(work, "1.6.0")
    git("add", "-A", cwd=work)
    git("commit", "-q", "-m", "1.6.0", cwd=work)
    git("tag", "v1.6.0", cwd=work)
    git("push", "-q", "-f", os.path.join(m.root, "origin.git"), "afresh:main", "v1.6.0", cwd=work)
    write(os.path.join(m.at, "env.example"), "mine\n")
    rc, out = m.run("update.sh", "--yes", "--channel", "main", "--force")
    said = m.result().get("message", "")
    check("said as what it is, with both ways out, in the card too", rc != 0 and all(w in out and w in said for w in (
        "no common history", "the public repository's history was started afresh", "clone the repository again",
        "./update.sh --channel stable")) and "local commits" not in out, (rc, out, said))
    check("...nothing was touched, stashed or restarted", version(m) == "1.4.0" and m.calls() == ""
          and "stashing" not in out and read(os.path.join(m.at, "env.example")) == "mine\n", (out, m.calls()))
    rc, out = m.run("update.sh", "--yes", "--channel", "main", "--dry-run")
    check("...a dry run says that a real one would stop", rc == 0 and "a real run would stop here" in out
          and "no common history" in out, (rc, out))
    rc, out = m.run("update.sh", "--yes", "--channel", "stable", "--force")
    check("...and the way out it names works", rc == 0 and version(m) == "1.6.0", (rc, out))
    m = released("up-commits").hermes(LINE % "0.18.0")
    git("checkout", "-q", "-B", "main", "v1.4.0", cwd=m.at)
    git("commit", "-q", "--allow-empty", "-m", "mine", cwd=m.at)
    rc, out = m.run("update.sh", "--yes", "--channel", "main")
    check("commits of one's own on a shared history are still called that", rc != 0 and "(local commits)" in out
          and "afresh" not in out and version(m) == "1.4.0", (rc, out))

    print("\n8. update.sh strands nobody")
    for name, printed, note in (("prints something odd", "Hermes (dev)", "NOTE: Could not tell"),
                                ("is missing", None, "NOTE: Hermes Agent is not installed"),
                                ("is 0.18", LINE % "0.18.0", "")):
        m = released("up-" + name.split()[-1].replace(".", ""))
        if printed:
            m.hermes(printed)
        rc, out = m.run("update.sh", "--yes")
        check("hermes %s: the update goes in" % name, rc == 0 and version(m) == "1.5.0"
              and m.result().get("ok") is True and note in out and ("NOTE: " + "Could" in out) == ("odd" in name),
              (rc, out))
    check("the end names Command-R", "press Command-R" in out and "reloads by itself" not in out, out[-1500:])
    check("...and is quiet about a background model that was not running", "WAS STOPPED" not in out, out[-1500:])
    # an update.sh from before this check has already swapped the code
    m = released("up-post", at="1.5.0").hermes(LINE % "1.1.0")
    rc, out = m.run("update.sh", "--post-update", "--yes")
    check("code already swapped: finished, with a warning at the start and at the end", rc == 0
          and "WARNING: " in out and "CHAT DOES NOT WORK YET" in out and "bootstrap" in m.calls(), (rc, out))
    check("...and in the card", "chat does not work" in m.result().get("message", ""), m.result())
    m = released("up-bg").hermes(LINE % "0.18.0")
    write(os.path.join(m.fx, "bg.running"), "")
    write(os.path.join(m.home, "Library/LaunchAgents/com.hermes.mlx-bg.plist"), "an older one")
    rc, out = m.run("update.sh", "--yes")
    check("a background model the update stopped: how to start it again", rc == 0 and not m.ran("bg.running")
          and "Background jobs › Start" in out and "background model was stopped" in m.result().get("message", ""),
          (rc, out[-1500:], m.result()))

    print("\n8b. local edits, and a run that installs nothing")
    m = released("up-dirty").hermes(LINE % "1.1.0")
    write(os.path.join(m.at, "env.example"), "mine\n")
    rc, out = m.run("update.sh", "--yes", "--force")
    check("--force with the wrong Hermes: stopped, and nothing was stashed", rc != 0 and "stashing" not in out
          and read(os.path.join(m.at, "env.example")) == "mine\n", (rc, out))
    m.hermes(LINE % "0.18.0")
    rc, out = m.run("update.sh", "--yes")
    check("with the right one and no --force: refused, as ever", rc != 0 and "uncommitted changes" in out
          and version(m) == "1.4.0", (rc, out))
    rc, out = m.run("update.sh", "--yes", "--force")
    check("--force stashes them and updates", rc == 0 and "stashing" in out and version(m) == "1.5.0"
          and "mine" not in read(os.path.join(m.at, "env.example")), (rc, out))
    write(os.path.join(m.at, "env.example"), "mine\n")
    rc, out = m.run("update.sh", "--yes", "--rebuild-app", "--force")
    check("only the app is to be built: edits are left alone", rc == 0 and m.ran("app.ran") and "stashing" not in out
          and read(os.path.join(m.at, "env.example")) == "mine\n", (rc, out))

    print("\n8c. the first step from the published 1.4.0, whose update.sh knows nothing of this")
    old = subprocess.run(["git", "-C", REPO, "show", "v1.4.0:update.sh"], capture_output=True, text=True)
    if old.returncode == 0:
        check("the fixture is the published text", old.stdout == read(OLD_UPDATE))
    for number, bad in (("0.18.0", False), ("1.1.0", True)):
        m = released("hop-" + number, published=True).hermes(LINE % number)
        check("premise: the text is the old one", "hermes_version" not in read(os.path.join(m.at, "update.sh")))
        rc, out = m.run("update.sh", "--yes")
        check("Hermes %s: the new code goes in and finishes the run%s" % (number, ", saying chat does not work" * bad),
              rc == 0 and version(m) == "1.5.0" and "continuing with the incoming update.sh" in out
              and ("CHAT DOES NOT WORK YET" in out) == bad and "bootstrap" in m.calls()
              and ("chat does not work" in m.result().get("message", "")) == bad, (rc, out, m.result()))

    print("\n9. update.sh --rebuild-app when there is nothing newer")
    def rebuilt(m, label):
        rc, out = m.run("update.sh", "--yes", "--rebuild-app", "--dry-run")
        check(label + "--dry-run only says so", rc == 0 and "would run app/build-app.sh" in out
              and not m.ran("app.ran"), (rc, out))
        rc, out = m.run("update.sh", "--yes")
        check(label + "without the option nothing is built", rc == 0 and "Nothing to do" in out
              and not m.ran("app.ran"), (rc, out))
        rc, out = m.run("update.sh", "--yes", "--rebuild-app")
        check(label + "the app is built, once, and no service is touched", rc == 0
              and read(os.path.join(m.fx, "app.ran")) == "ran\n" and "bootstrap" not in m.calls(), (rc, out, m.calls()))
        r = m.result()
        check(label + "it says to quit and reopen, and that Full Disk Access is gone", "FULL DISK ACCESS" in out
              and "quit Hermes Assistant from the menu bar" in out and r.get("ok") is True
              and "Full Disk Access" in r.get("message", ""), (out, r))
        write(os.path.join(m.fx, "app.fails"), "")
        rc, out = m.run("update.sh", "--yes", "--rebuild-app")
        check(label + "a build that fails is a failure", rc != 0 and m.result().get("ok") is False, (rc, m.result()))
    rebuilt(released("app-git", at="1.5.0").hermes(LINE % "0.18.0"), "git: ")
    m = released("app-main", at="1.5.0").hermes(LINE % "0.18.0")
    git("checkout", "-q", "-B", "main", "v1.5.0", cwd=m.at)
    rc, out = m.run("update.sh", "--yes", "--channel", "main", "--rebuild-app")
    check("main channel, nothing newer there: only the app is built, no service restarts", rc == 0 and m.calls() == ""
          and read(os.path.join(m.fx, "app.ran")) == "ran\n" and "everything on origin/main" in out, (rc, out, m.calls()))
    git("reset", "-q", "--hard", "v1.4.0", cwd=m.at)
    rc, out = m.run("update.sh", "--yes", "--channel", "main", "--rebuild-app")
    check("...something newer: a normal update, and the app", rc == 0 and version(m) == "1.5.0"
          and "bootstrap" in m.calls() and read(os.path.join(m.fx, "app.ran")) == "ran\nran\n", (rc, out))
    m = fresh("app-tar").hermes(LINE % "0.18.0")
    release_files(m, "1.4.0")
    rebuilt(m, "tarball: ")
    m = released("app-update").hermes(LINE % "0.18.0")
    rc, out = m.run("update.sh", "--yes", "--rebuild-app")
    check("with a newer release: updated, and built once", rc == 0 and version(m) == "1.5.0"
          and read(os.path.join(m.fx, "app.ran")) == "ran\n", (rc, out))

    print("\n10. the tarball path")
    m = fresh("tar-newer").hermes(LINE % "1.1.0")
    release_files(m, "1.5.0")
    before = {f: read(os.path.join(m.at, f)) for f in FILES}
    rc, out = m.run("update.sh", "--yes")
    check("another version: downloaded and checked, not installed, no backup made", rc != 0 and version(m) == "1.4.0"
          and "This update was not installed" in out and m.calls() == ""
          and before == {f: read(os.path.join(m.at, f)) for f in FILES}
          and not [f for f in m.files() if "backup" in f], (rc, out, m.files()))
    m.hermes(LINE % "0.18.0")
    rc, out = m.run("update.sh", "--yes")
    check("0.18: installed", rc == 0 and version(m) == "1.5.0", (rc, out))


def release_files(m, v):
    """The release v as GitHub serves it, for the curl stub."""
    web, top = os.path.join(m.fx, "web"), "hermes-assistant-" + v
    tree(os.path.join(m.root, "rel", top), v)
    os.makedirs(web, exist_ok=True)
    name = top + "-source.tar.gz"
    with tarfile.open(os.path.join(web, name), "w:gz") as t:
        t.add(os.path.join(m.root, "rel", top), arcname=top)
    with open(os.path.join(web, name), "rb") as f:
        write(os.path.join(web, "SHA256SUMS"), "%s  %s\n" % (hashlib.sha256(f.read()).hexdigest(), name))
    write(os.path.join(web, "latest"), json.dumps({"tag_name": "v" + v, "assets": [
        {"name": n, "browser_download_url": "https://example.invalid/" + n} for n in (name, "SHA256SUMS")]}))


def words():
    print("\n11. what the dashboard says about a release with a new app")
    js = read(os.path.join(REPO, "dashboard/aux_update.js"))
    check("the update card names the command, quitting and Full Disk Access",
          "./update.sh --rebuild-app" in js and "from the menu bar and open it again" in js
          and "Full Disk Access" in js)
    ob = read(os.path.join(REPO, "dashboard/aux_onboarding.js"))
    row = ob[ob.index('id: "command_check"'):]
    row = re.sub(r'"\s*\+\s*"', "", row[:row.index("},")])
    check("the network table has the agent's command scanner: what comes in, what goes out, how to stop it",
          all(w in row for w in ("tirith", "GitHub", "OSV.dev", "deps.dev", "ecosyste.ms", "about once a day",
                                 "security.tirith_enabled: false")) and "toggle: null" in row, row)


try:
    for part in (installer, python_lookup, updater, words):
        part()
except Exception as e:
    traceback.print_exc()
    check("the suite ran to the end", False, "%s: %s" % (type(e).__name__, e))
finally:
    shutil.rmtree(TMP, ignore_errors=True)
print("\nTESTS %d passed %d failed" % (PASSES[0], len(FAILS)))
sys.exit(1 if FAILS else 0)
