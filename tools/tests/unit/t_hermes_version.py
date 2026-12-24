#!/usr/bin/env python3
"""Which Hermes Agent this app works with: dashboard/hermes_version.py, and what
the dashboard and doctor do with its answer.

BEFORE: nothing looked at the version. On a Hermes 1.x every new chat ended in
`session.create`'s raw error (after the model had been loaded for it), and
doctor PASSed any version that printed one.

NOW, with 0.18.x as the supported version, known in one file:
  * what `hermes --version` prints and the files of the installed tree are both
    judged; "another version" wins, "could not tell" never counts as one;
  * a chat turn on a known other version is refused before the message is stored,
    before the model is woken and before serve is asked, in one sentence that says
    nothing was run and how to get back; an unknown one goes on as it always did;
  * the look-up runs no program, reads nothing twice, and notices a change; it
    believes the files only when it is plain that the command runs them;
  * the way to 0.18 names the model that is served on this Mac;
  * doctor FAILs a known other version and WARNs on one it cannot read.

Real modules, a throwaway HOME, stub `hermes` programs. Nothing is installed.
"""
import ast
import importlib.util
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import urllib.parse
import uuid

_HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get("HERMES_REPO") or os.path.dirname(os.path.dirname(os.path.dirname(_HERE)))
DASH = os.path.join(REPO, "dashboard")
TMP = tempfile.mkdtemp(prefix="hermes-ver-")
HOME = os.environ["HOME"] = os.path.join(TMP, "home")
os.makedirs(HOME)
sys.path.insert(0, DASH)

import hermes_version as hv  # noqa: E402
import hermes_rpc            # noqa: E402

FAILS, PASSES = [], [0]
BIN = os.path.join(HOME, ".local", "bin", "hermes")
TREE = os.path.join(HOME, ".hermes", "hermes-agent")
LINE = "Hermes Agent v%s (2026.7.1) · upstream 7c1a029a\nProject: /x/hermes-agent\nPython: 3.11.9\n"


def check(name, cond, extra=""):
    if cond:
        PASSES[0] += 1
        print("  ok   %s" % name)
    else:
        FAILS.append(name)
        print("  FAIL %s\n    | %s" % (name, str(extra)[-900:]))


def write(path, text, mode=None):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    if mode:
        os.chmod(path, mode)


def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def program(path, printed, rc=0, python=None):
    """A `hermes` as pip writes it: a Python script that names its Python and
    imports hermes_cli. It leaves a marker when it is run at all."""
    write(path, "#!%s\n# -*- coding: utf-8 -*-\nimport sys\nif True:\n    open(%r, 'w').close()\n    print(%r)\n"
                "    sys.exit(%d)\nfrom hermes_cli.main import main\nsys.exit(main())\n"
          % (python or sys.executable, os.path.join(TMP, "ran"), printed or "", rc), 0o755)


def environment(env, packages=True):
    """What `python -m venv` leaves, as far as anybody looks at it."""
    os.makedirs(os.path.join(env, "bin"), exist_ok=True)
    python = os.path.join(env, "bin", "python3")
    if not os.path.lexists(python):
        os.symlink(sys.executable, python)
    write(os.path.join(env, "pyvenv.cfg"), "home = %s\nversion_info = 3.11\n" % os.path.dirname(sys.executable))
    if packages:
        os.makedirs(os.path.join(env, "lib", "python3.11", "site-packages"), exist_ok=True)
    return python


LAUNCHER = '#!/usr/bin/env bash\nunset PYTHONPATH\nunset PYTHONHOME\nexec "%s/venv/bin/hermes" "$@"\n'


def hermes(printed=None, rc=0, init=None, stamp=None, newer=False):
    """Install a stub: what it prints and, with init, the tree it belongs to,
    shaped as Hermes installs it: ~/.local/bin/hermes execs <tree>/venv/bin/hermes,
    a Python script of an environment that points back at the tree."""
    shutil.rmtree(os.path.join(HOME, ".hermes"), ignore_errors=True)
    shutil.rmtree(os.path.join(HOME, ".local"), ignore_errors=True)
    if init is None:
        write(BIN, "#!/bin/bash\ntouch '%s/ran'\ncat <<'EOT'\n%s\nEOT\nexit %d\n" % (TMP, printed or "", rc), 0o755)
    else:
        python = environment(os.path.join(TREE, "venv"))
        program(os.path.join(TREE, "venv", "bin", "hermes"), printed, rc, python)
        write(BIN, LAUNCHER % TREE, 0o755)
        write(os.path.join(TREE, "hermes_cli", "__init__.py"), init)
        if stamp:
            write(os.path.join(TREE, "install-stamp.json"), stamp)
        if newer:
            write(os.path.join(TREE, "hermes_cli", "web_server_session_relay.py"), "")
    if os.path.exists(os.path.join(TMP, "ran")):
        os.unlink(os.path.join(TMP, "ran"))


def ran():
    return os.path.exists(os.path.join(TMP, "ran"))


OLD_INIT = '"""Hermes CLI"""\nimport os\n\n__version__ = "%s"\n__release_date__ = "2026.7.1"\n'
# 1.x serves the number lazily, from a stamp file
NEW_INIT = '__release_date__ = "2026.9.24"\n__version__: str\n\ndef __getattr__(name):\n    return ""\n'


def judging():
    print("\n1. what `hermes --version` prints")
    for text, want in (
            (LINE % "0.18.0", ("ok", "0.18.0")), (LINE % "0.18.7", ("ok", "0.18.7")),
            ("Hermes Agent v0.18.0", ("ok", "0.18.0")), ("hermes 0.18.1", ("ok", "0.18.1")),
            ("Update available\n" + LINE % "0.18.0", ("ok", "0.18.0")),
            (LINE % "1.1.0", ("other", "1.1.0")), (LINE % "0.17.4", ("other", "0.17.4")),
            (LINE % "0.180.0", ("other", "0.180.0")), (LINE % "0.1.18", ("other", "0.1.18")),
            ("", ("unknown", "")), ("Hermes Agent (development build)", ("unknown", "")),
            ("hermes: this needs Python 3.11", ("unknown", "")),
            ("Traceback (most recent call last):\n  File \"/x/0.18/y.py\"", ("unknown", ""))):
        check("%r -> %s" % (text.splitlines()[0][:44] if text else "", want), hv.judge(text) == want,
              hv.judge(text))

    print("\n2. the installed files, without running anything")
    for name, kw, want in (
            ("0.18 names its version in hermes_cli/__init__.py", dict(init=OLD_INIT % "0.18.0"), ("ok", "0.18.0")),
            ("an older one", dict(init=OLD_INIT % "0.16.2"), ("other", "0.16.2")),
            ("1.x: the stamp file has it", dict(init=NEW_INIT, stamp='{"baseVersion": "1.1.0"}'), ("other", "1.1.0")),
            ("1.x without a number: the file only it has", dict(init=NEW_INIT, newer=True), ("other", "")),
            ("...and that file wins over a number that says 0.18",
             dict(init=OLD_INIT % "0.18.0", newer=True), ("other", "")),
            ("no number and no such file: could not tell", dict(init=NEW_INIT), ("unknown", "")),
            ("a stamp that does not know (0.0.0), or is not JSON: could not tell",
             dict(init=NEW_INIT, stamp='{"baseVersion": "0.0.0"}'), ("unknown", "")),
            ("a hermes that belongs to no tree: could not tell", dict(), ("unknown", ""))):
        hermes("nothing", **kw)
        got = hv.installed()
        check(name, got == want and not ran(), (got, ran()))
    hermes("x", init=NEW_INIT, stamp="{broken")
    check("a broken stamp is not an error", hv.installed() == ("unknown", ""), hv.installed())
    venv = os.path.join(TMP, "pipx", "venvs", "hermes")
    write(os.path.join(venv, "lib", "python3.11", "site-packages", "hermes_cli", "__init__.py"), OLD_INIT % "1.2.0")
    program(os.path.join(venv, "bin", "hermes"), "x", 0, environment(venv))
    os.unlink(BIN)
    os.symlink(os.path.join(venv, "bin", "hermes"), BIN)
    check("a link into an environment of its own is followed", hv.installed() == ("other", "1.2.0"), hv.installed())
    os.unlink(BIN)
    os.symlink(os.path.join(venv, "gone", "hermes"), BIN)
    check("a link to nothing: missing", hv.installed() == ("missing", ""), hv.installed())

    # what pip once left beside ~/.local/bin/hermes is not what it starts
    hermes("x", init=OLD_INIT % "0.18.0")
    for at in (".local/lib/python3.11/site-packages", ""):
        write(os.path.join(HOME, at, "hermes_cli", "__init__.py"), OLD_INIT % "0.12.0")
    check("a copy pip left in ~/.local/lib, or one in the home folder, is not taken for it",
          hv.installed() == ("ok", "0.18.0"), hv.installed())
    shutil.rmtree(os.path.join(HOME, "hermes_cli"))
    py311 = os.path.join(TMP, "py", "bin", "python3.11")
    write(py311, "")                          # only its name and place count here
    program(BIN, "x", 0, py311)
    check("...but it is when the command is pip's own", hv.installed() == ("other", "0.12.0"), hv.installed())
    # 1.1.0: one more small script, which execs the Python of its own store
    hermes("x", init=NEW_INIT, stamp='{"baseVersion": "1.1.0"}')
    inner = os.path.join(TREE, ".hermes", "bin", "hermes")
    python = write(os.path.join(HOME, "store", "py 3", "bin", "python3"), "") or os.path.join(
        HOME, "store", "py 3", "bin", "python3")
    write(BIN, "#!/bin/sh\nexec %s \"$@\"\n" % inner, 0o755)
    write(inner, "#!/bin/sh\nexec '%s' -I -c 'import sys' \"$@\"\n" % python, 0o755)
    check("1.1.0's own layout: the last script counts, not the Python behind it",
          hv.installed() == ("other", "1.1.0"), hv.installed())
    launchers()
    hermes("x", init=OLD_INIT % "0.18.0")
    shutil.move(TREE, TREE + ".away")
    check("the small script is there, but what it starts is gone: missing", hv.installed() == ("missing", ""),
          hv.installed())
    shutil.move(TREE + ".away", TREE)
    check("...and noticed when it is back", hv.installed() == ("ok", "0.18.0"), hv.installed())

    shutil.rmtree(os.path.join(HOME, ".local"))
    os.environ["PATH"], keep = "/usr/bin:/bin", os.environ["PATH"]
    check("no hermes at all: missing", hv.installed() == ("missing", ""), hv.installed())
    os.environ["PATH"] = os.path.join(TMP, "else where") + ":/usr/bin:/bin"
    there = os.path.join(TMP, "else where", "hermes")
    write(there, "#!/bin/sh\necho 'Hermes Agent v0.18.0'\n", 0o755)
    write(os.path.join(TMP, "a js engine", "hermes"),
          "#!/bin/sh\necho 'Hermes JavaScript compiler and Virtual Machine.'\necho '  Hermes release version: 0.12.0'\n", 0o755)
    os.environ["PATH"] = os.path.join(TMP, "a js engine") + ":" + os.environ["PATH"]
    got = hv.look()
    check("one that is only elsewhere on PATH is not the one this app starts: missing, and where it is",
          got[0] == "missing" and there in got[2] and hv.installed() == ("missing", ""), got)
    said = hv.sentence(*got)
    check("...said without calling it not installed", said == "Hermes Agent is not where this app starts it: it is "
          "at %s, and this app starts ~/.local/bin/hermes." % there, said)
    text = "\n".join(hv.steps())
    check("...the way there is a link, not a download", "ln -s '%s' ~/.local/bin/hermes" % there in text
          and "./install.sh" in text and "curl" not in text, text)
    write(there, "#!/bin/sh\necho 'Hermes Agent v1.1.0'\n", 0o755)
    check("...unless it is another version", hv.look()[:2] == ("other", "1.1.0")
          and "'%s' gateway stop" % there in "\n".join(hv.steps(back=True)), hv.look())
    for said in ("Hermes JavaScript compiler\n  Hermes release version: 0.12.0", "hermes 1.10.0+abc", "hermes 0.18.0"):
        write(there, "#!/bin/sh\ncat <<'EOT'\n%s\nEOT\n" % said, 0o755)
        got, text = hv.look(), "\n".join(hv.steps())
        check("another program of that name (%s): Hermes Agent is missing, and the steps install it" % said.split("\n")[0],
              got == ("missing", "", "") and there not in text and "curl " in text and "ln -s" not in text
              and there not in "\n".join(hv.steps(back=True)), (got, text))
    os.environ["PATH"] = keep

    print("\n3. looked up once, until something changes")
    hermes(init=OLD_INIT % "0.18.0")
    hv.installed()
    reads = []
    real = hv._head
    hv._head = lambda p, n=8192: (reads.append(p), real(p, n))[1]
    try:
        for _ in range(50):
            hv.installed()
        check("50 turns read no file", reads == [], reads)
        t = time.perf_counter()
        for _ in range(200):
            hv.installed()
        ms = (time.perf_counter() - t) * 1000 / 200
        check("a look-up costs under 2 ms", ms < 2, ms)
        write(os.path.join(TREE, "hermes_cli", "__init__.py"), OLD_INIT % "1.1.0")
        check("an update of Hermes is noticed at the next turn", hv.installed() == ("other", "1.1.0") and reads,
              hv.installed())
        write(os.path.join(TREE, "hermes_cli", "__init__.py"), OLD_INIT % "0.18.0")
        check("...and so is the way back", hv.installed() == ("ok", "0.18.0"), hv.installed())
        write(os.path.join(TREE, "hermes_cli", "web_server_session_relay.py"), "")
        check("...and a file that appears", hv.installed()[0] == "other", hv.installed())
    finally:
        hv._head = real

    print("\n4. both kinds of evidence together (the scripts and doctor)")
    for name, kw, quick, want, must_run in (
            ("files and output agree", dict(printed=LINE % "0.18.0", init=OLD_INIT % "0.18.0"), False, "ok", True),
            ("quick: the files are enough", dict(printed=LINE % "0.18.0", init=OLD_INIT % "0.18.0"), True, "ok", False),
            ("quick: files that do not say: it is run", dict(printed=LINE % "0.18.0"), True, "ok", True),
            ("0.18 by its files, prints something odd: good", dict(printed="hello", init=OLD_INIT % "0.18.0"),
             False, "ok", True),
            ("0.18 by its files, but the command fails: 0.18, with a remark",
             dict(printed="Traceback", rc=1, init=OLD_INIT % "0.18.0"), False, "ok", True),
            ("...it fails and says another version: that counts",
             dict(printed=LINE % "1.1.0", rc=1, init=OLD_INIT % "0.18.0"), False, "other", True),
            ("no files, and the command fails: could not tell", dict(printed="Traceback", rc=1), False, "unknown", True),
            ("output says another version, files say 0.18", dict(printed=LINE % "1.1.0", init=OLD_INIT % "0.18.0"),
             False, "other", True),
            ("files say another version: not even run", dict(printed=LINE % "0.18.0", init=OLD_INIT % "1.1.0"),
             False, "other", False),
            ("nothing says anything", dict(printed="hello"), False, "unknown", True)):
        hermes(**kw)
        got = hv.look(quick=quick)
        failed = kw.get("rc") and want != "other"
        check(name, got[0] == want and ran() == must_run and ("did not work" in got[2]) == bool(failed), (got, ran()))

    def hangs(cmd, **kw):
        raise subprocess.TimeoutExpired(cmd, 30, output=said)
    keep, subprocess.run = subprocess.run, hangs
    try:
        for said, init, want in (((LINE % "1.1.0").encode(), OLD_INIT % "0.18.0", "other"),
                                 ((LINE % "0.18.0").encode(), None, "ok"), (None, OLD_INIT % "0.18.0", "ok"),
                                 (None, None, "unknown")):
            hermes("x", init=init)
            got = hv.look()
            check("a command that hangs after printing %s: %s" % ((said or b"nothing")[:20], want),
                  got[0] == want and (want == "other" or "did not work" in got[2]), got)
    finally:
        subprocess.run = keep


def launchers():
    """~/.local/bin/hermes in the shapes people have. Every command here is a
    working 0.18, and a 1.0.6 that pip once left lies beside it."""
    real, py = os.path.join(TREE, "venv", "bin", "hermes"), os.path.join(TMP, "py", "bin")
    for v in ("3.12", "3.13"):
        write(os.path.join(py, "python" + v), "")
    spaced = os.path.join(TMP, "a b", "env")
    unknown, ok = ("unknown", ""), ("ok", "0.18.0")
    for name, text, want in (
            ("Hermes' own", LAUNCHER % TREE, ok),
            ("...with a comment, set -e and a variable in it",
             '#!/bin/sh\n# mine\nset -eu\nexport FOO=1\nBAR="a b"\nexec %s "$@"\n' % real, ok),
            ("$HOME in the path", '#!/bin/bash\nexec "$HOME/.hermes/hermes-agent/venv/bin/hermes" "$@"\n', unknown),
            ("exec env", '#!/bin/bash\nexec env FOO=1 "%s" "$@"\n' % real, unknown),
            ("exec /usr/bin/env", '#!/bin/bash\nexec /usr/bin/env FOO=1 "%s" "$@"\n' % real, unknown),
            ("two execs, the first program absent", '#!/bin/bash\nif [ -x "/nope/hermes" ]; then\n'
             '  exec "/nope/hermes" "$@"\nfi\nexec "%s" "$@"\n' % real, unknown),
            ("...on one line", '#!/bin/bash\n[ -x /nope/hermes ] && exec /nope/hermes "$@"\nexec "%s" "$@"\n' % real, unknown),
            ("no exec", '#!/bin/bash\n"%s" "$@"\n' % real, unknown),
            ("a PYTHONPATH of its own", '#!/bin/bash\nexport PYTHONPATH=/x\nexec "%s" "$@"\n' % real, unknown),
            ("a program, not a script", "\x7fELF or so", unknown)):
        hermes(LINE % "0.18.0", init=OLD_INIT % "0.18.0")
        for v in ("3.11", ""):
            write(os.path.join(HOME, ".local/lib/python%s/site-packages/hermes_cli/__init__.py" % v if v else
                               os.path.join(HOME, "hermes_cli/__init__.py")), OLD_INIT % "1.0.6")
        write(BIN, text, 0o755)
        got = hv.installed()
        check("launcher, %s: %s" % (name, want[0]), got == want and hv.refusal() == "" and not ran(), got)
        if text[:2] == "#!":
            got = hv.look(), hv.look(quick=True)
            check("...and the scripts take it for what it is", [g[:2] for g in got] == [ok, ok], got)
    shutil.rmtree(os.path.join(HOME, "hermes_cli"))

    # pip install --user, by two Pythons: the one in the first line counts
    for v, n in (("3.11", "1.0.6"), ("3.12", "0.18.0")):
        write(os.path.join(HOME, ".local/lib/python%s/site-packages/hermes_cli/__init__.py" % v), OLD_INIT % n)
    for python, want in ((py + "/python3.12", ok), (py + "/python3.11", ("other", "1.0.6")),
                         (py + "/python3.13", unknown), ("/nope/python3.11", ("missing", ""))):
        program(BIN, LINE % "0.18.0", 0, python)
        check("pip --user, run by %s: %s" % (os.path.basename(python), want[0]), hv.installed() == want, hv.installed())
    # python.org's and Homebrew's Pythons keep such packages somewhere else
    fw = os.path.join(TMP, "Python.framework", "Versions", "3.11", "bin", "python3.11")
    write(fw, "")
    write(os.path.join(HOME, "Library/Python/3.11/lib/python/site-packages/hermes_cli/__init__.py"), OLD_INIT % "0.18.0")
    program(BIN, LINE % "0.18.0", 0, fw)
    check("...by a python.org 3.11: the copy in ~/.local/lib is not its own", hv.installed() == ok, hv.installed())
    program(BIN, LINE % "0.18.0", 0, "/usr/bin/env python3")
    check("...by whatever python3 is first: could not tell", hv.installed() == unknown, hv.installed())
    program(BIN, LINE % "0.18.0", 0, py + "/python3.11")
    write(BIN, read(BIN).replace("import sys\n", "import sys\nsys.path.insert(0, '/x')\n", 1), 0o755)
    check("...by a script that changes where it looks: could not tell", hv.installed() == unknown, hv.installed())
    write(BIN, "#!%s/python3.11\nimport os\nos.execv('%s', ['hermes'])\n" % (py, real), 0o755)
    check("...a Python script of somebody's own: could not tell", hv.installed() == unknown, hv.installed())

    # an environment of its own, its path with a space (pip's longer first lines)
    write(os.path.join(spaced, "lib/python3.11/site-packages/hermes_cli/__init__.py"), OLD_INIT % "0.18.0")
    environment(spaced)
    write(BIN, "#!/bin/sh\n\'\'\'exec\' \"%s/bin/python3\" \"$0\" \"$@\"\n\' \'\'\'\nimport sys\n"
               "from hermes_cli.main import main\n" % spaced, 0o755)
    check("a path with a space in it", hv.installed() == ok, hv.installed())
    write(os.path.join(spaced, "lib/python3.12/site-packages/hermes_cli/__init__.py"), OLD_INIT % "1.0.6")
    check("...with packages of two Pythons: pyvenv.cfg says which", hv.installed() == ok, hv.installed())
    shutil.rmtree(os.path.join(spaced, "lib"))
    site = os.path.join(environment(spaced) and spaced, "lib/python3.11/site-packages")
    write(os.path.join(TMP, "work", "hermes_cli", "__init__.py"), OLD_INIT % "0.18.0")
    write(os.path.join(TMP, "a b", "hermes_cli", "__init__.py"), OLD_INIT % "1.0.6")
    write(os.path.join(site, "__editable___hermes_agent_0_18_0_finder.py"),
          "MAPPING: dict[str, str] = {'cli': '%s/work/cli', 'hermes_cli': '%s/work/hermes_cli'}\n" % (TMP, TMP))
    check("an environment that points at a checkout elsewhere: that one, not the folder around it",
          hv.installed() == ok, hv.installed())
    write(os.path.join(TMP, "work", "hermes_cli", "__init__.py"), OLD_INIT % "1.1.0")
    check("...and a change there is noticed", hv.installed() == ("other", "1.1.0"), hv.installed())


def cli(*args, python=sys.executable):
    p = subprocess.run([python, os.path.join(DASH, "hermes_version.py")] + list(args),
                       capture_output=True, text=True, timeout=60, env=dict(os.environ, HOME=HOME, PATH="/usr/bin:/bin"))
    return p.returncode, p.stdout


def words():
    print("\n5. what the scripts ask it")
    hermes(LINE % "0.18.0")
    check("supported: exit 0", cli("check") == (0, "Hermes Agent 0.18.0\n"), cli("check"))
    hermes(LINE % "1.1.0")
    rc, out = cli("check")
    check("another version: exit 3, one line: which one, tested with 0.18, newer ones fail",
          rc == 3 and out.count("\n") == 1 and "Hermes Agent 1.1.0" in out and "tested with 0.18" in out
          and "new chats fail" in out, (rc, out))
    hermes(LINE % "0.17.0")
    check("an older one is not called newer", "newer" not in cli("check")[1] and cli("check")[0] == 3, cli("check"))
    hermes("no number here")
    rc, out = cli("check")
    check("could not tell: exit 4, said plainly", rc == 4 and out.startswith("Could not tell") and "0.18" in out, (rc, out))
    os.unlink(BIN)
    check("not installed: exit 5", cli("check") == (5, "Hermes Agent is not installed on this Mac.\n"), cli("check"))
    check("a wrong call is neither of them", cli("chekc")[0] == 2 and cli("steps", "--bakc")[0] == 2)
    apple = "/usr/bin/python3"
    if os.path.exists(apple) and subprocess.run([apple, "-c", "0"], capture_output=True).returncode == 0:
        check("Apple's own python3 runs it too", cli("check", python=apple)[0] == 5, cli("check", python=apple))
    else:
        print("  SKIP this Mac has no working /usr/bin/python3")
    ast.parse(open(os.path.join(DASH, "hermes_version.py"), encoding="utf-8").read(), feature_version=(3, 9))

    fresh = cli("steps")[1]
    # Hermes 1.x with its own config, and a session file
    theirs = 'model:\n  default: "anthropic/claude-opus-4.6"\n  provider: "auto"\n  base_url: "https://openrouter.ai/api/v1"\n'
    data = os.path.dirname(TREE)
    config = os.path.join(data, "config.yaml")
    hermes(LINE % "1.1.0", init=OLD_INIT % "1.1.0")
    write(os.path.join(data, "state.db"), "")
    write(config, theirs)
    back = cli("steps", "--back")[1]
    for text in (fresh, back):
        lines = [l.strip() for l in text.splitlines()]
        want = [
            "curl -fsSL -o hermes-0.18-install.sh https://raw.githubusercontent.com/NousResearch/hermes-agent/"
            "v2026.7.1/scripts/install.sh",
            'echo "a93c65b01ea392e179cf872e182bd01a2b65c0c15f17833e9f9569033ef10e07  hermes-0.18-install.sh" '
            "| shasum -a 256 -c",
            "bash hermes-0.18-install.sh --branch v2026.7.1 --commit 19d4174454624a1ca91bc47b8f2a7ae8c3b4b5d3 "
            "--skip-setup",
            "~/.local/bin/hermes --version", "./install.sh"]
        at = [lines.index(w) if w in lines else -1 for w in want]
        check("the steps are there, whole, in order", -1 not in at and at == sorted(at), (at, text))
        check("the checksum has to say OK, and no hermes update", "must say OK" in text
              and "Do not run `hermes update`" in text, text)
        check("not the link that installs the newest one", "hermes-agent.nousresearch.com" not in text, text)
    # the pinned installer fetches the tag without storing it, so it cannot turn
    # an existing (shallow) checkout around: the old one has to stand aside
    check("back from another version: the old checkout is moved, never deleted",
          "mv ~/.hermes/hermes-agent " in back and "rm " not in back and "mv ~/.hermes" not in fresh, back)
    lines = [l.strip() for l in back.splitlines() if l.startswith("    ")]
    want = ["~/.local/bin/hermes gateway stop", "./install-services.sh --uninstall", "mkdir ~/.hermes/before-0.18",
            "mv ~/.hermes/hermes-agent ~/.hermes/state.db* ~/.hermes/config.yaml ~/.hermes/before-0.18/",
            "cp config.yaml ~/.hermes/config.yaml"]
    check("...before anything is downloaded, in this order: gateway, services, old files, this folder's config.yaml",
          lines[:5] == want and lines[5].startswith("curl ") and lines[-2] == "./install.sh", back)
    check("...and the gateway comes back last, after the installer's question about it is answered n",
          lines[-1].startswith("~/.local/bin/hermes gateway install") and "answer n" in back and "answer n" in fresh, back)
    check("...the folder the commands are run in is named", all(
        "in the Hermes Assistant folder" in t.splitlines()[0] for t in (fresh, back)), back)
    os.makedirs(os.path.join(data, "before-0.18"))
    check("...and why config.yaml moves: it does not use the server on this Mac (it may well name the right model)",
          "does not use the model server on this Mac" in back and "names another model" not in back, back)
    # update.sh feeds the file on stdin, from whatever folder it was started in
    other = os.path.join(TMP, "stdin")
    write(os.path.join(other, "config.yaml"), theirs)
    os.makedirs(os.path.join(other, "in"))
    active = os.path.join(data, "dashboard", "active-model")
    for name in ("", "mlx-community/Qwen3.5-4B-4bit"):
        if name:
            write(active, name)
        with open(os.path.join(DASH, "hermes_version.py"), encoding="utf-8") as f:
            p = subprocess.run([sys.executable, "-", "steps", "--back"], stdin=f, cwd=os.path.join(other, "in"),
                               stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=dict(os.environ, HOME=HOME))
        want = cli("steps", "--back")[1]
        check("the same steps when the file comes on stdin (%s)" % (name or "the default model"),
              p.stdout == want and ("config set model.default" in want) == bool(name), (p.stdout, want))
    if os.path.exists(active):
        os.unlink(active)
    check("a second time: a name that is free", "mkdir ~/.hermes/before-0.18-2\n" in cli("steps", "--back")[1])
    write(config, read(os.path.join(REPO, "config.yaml")))
    text = cli("steps", "--back")[1]
    check("a config.yaml that uses the model on this Mac stays", "config.yaml" not in text, text)
    hermes(LINE % "0.17.0", init=OLD_INIT % "0.17.0")
    write(os.path.join(data, "state.db"), "")
    text = cli("steps", "--back")[1]
    check("an older version: its session file stays", "state.db" not in text and "mv ~/.hermes/hermes-agent " in text, text)
    check("no config.yaml: this folder's goes in before the installer writes its own",
          0 < text.find("cp config.yaml ~/.hermes/config.yaml") < text.find("curl "), text)
    shutil.rmtree(TREE)
    check("no old checkout: nothing to move", "mv ~/.hermes/hermes-agent" not in cli("steps", "--back")[1])

    print("\n5b. does the agent's config.yaml use the model on this Mac")
    big, small, chosen = hv.DEFAULT_MODEL, "mlx-community/Qwen3.5-4B-4bit", os.path.join(data, "dashboard", "active-model")
    shell, svc = read(os.path.join(REPO, "mlx-server.sh")), read(os.path.join(DASH, "server.py"))
    check("premise: the model without a choice is the one mlx-server.sh, server.py and config.yaml name",
          'DEFAULT_MODEL="%s"' % big in shell and 'DEFAULT_MODEL = "%s"' % big in svc
          and "\n  default: %s\n" % big in read(os.path.join(REPO, "config.yaml")))
    here = "  default: %s\n  base_url: http://127.0.0.1:8080/v1\n" % big
    for name, text, want in (
            ("the one from this folder", read(os.path.join(REPO, "config.yaml")), 0), ("the one Hermes writes", theirs, 3),
            ("localhost, a slash, a comment", "model:\n  default: '%s' # it\n  base_url: http://localhost:8080/v1/  # here\n" % big, 0),
            ("no model named", "model:\n  base_url: http://127.0.0.1:8080/v1\n", 6),
            ("another model of this Mac", "model:\n" + here.replace(big, small), 6),
            ("`model:` for the name, as Hermes allows", "model:\n" + here.replace("default", "model"), 0),
            ("a folder for the model", "model:\n" + here.replace(big, "/x/y"), 4),
            ("a name from a variable", "model:\n" + here.replace(big, "${M}"), 4),
            ("a provider of its own beside our address", "model:\n  provider: anthropic\n" + here, 4),
            ("...auto, and Hermes' names for a local one", "model:\n  provider: auto\n" + here, 0),
            ("the block twice", "model:\n" + here + "model:\n" + here, 4),
            ("a deeper address is not the block's", "model:\n  default: x\n  more:\n    base_url: http://127.0.0.1:8080/v1\n", 3),
            ("no address", "model:\n  default: x\nterminal:\n  base_url: http://127.0.0.1:8080/v1\n", 3),
            ("only a name", "model: anthropic/claude-opus-4.6\n", 3), ("a commented address", theirs.replace(
                "  base_url", "  # base_url: http://127.0.0.1:8080/v1\n  base_url"), 3),
            ("a form it does not read", "model: {base_url: x}\n", 4), ("no model block", "a: 1\n", 4), ("no file", None, 5)):
        if text is None:
            os.unlink(config)
        else:
            write(config, text)
        check("%s: exit %d" % (name, want), cli("config")[0] == want, cli("config"))
    write(config, read(os.path.join(REPO, "config.yaml")))
    for text, want in (("", 0), (big + "\n", 0), (small, 6), ("two names", 4)):
        write(chosen, text)
        check("the dashboard's choice is %r: exit %d" % (text[:30], want), cli("config")[0] == want, cli("config"))
    write(chosen, small + "\n")
    check("...the served model, for the scripts", cli("model") == (0, small + "\n"), cli("model"))

    print("\n5c. the steps, with a small model chosen in the dashboard")
    line = "~/.local/bin/hermes config set model.default " + small

    def shown(*args):
        return [l.strip() for l in cli("steps", *args)[1].splitlines() if l.startswith("    ")]
    for name, text, want in (("theirs, so this folder's takes its place", theirs, True), ("none, the same", None, True),
                             ("the big model of this Mac", read(os.path.join(REPO, "config.yaml")), True),
                             ("the small one already", "model:\n" + here.replace(big, small), False)):
        for args in ((), ("--back",)):
            hermes(LINE % "1.1.0", init=OLD_INIT % "1.1.0") if args else shutil.rmtree(os.path.join(HOME, ".local"), True)
            write(chosen, small)
            if text is None:
                os.path.exists(config) and os.unlink(config)
            else:
                write(config, text)
            got = shown(*args)
            kept_theirs = text == theirs and not args       # not moved: the end of install.sh deals with it
            check("config.yaml %s%s: %s" % (name, " (back)" * bool(args), "the agent is given it" if want else "nothing to set"),
                  (line in got) == (want and not kept_theirs) and (line not in got or got.index(line) == got.index(
                      "~/.local/bin/hermes --version") + 1 == got.index("./install.sh") - 1), got)
    write(chosen, "x;touch y")
    check("a choice that is no name is not handed to a shell", "touch y" not in " ".join(shown("--back")).replace(
        "'", ""), shown("--back"))
    write(chosen, "a;touch")
    check("...and one with a `;` is quoted", line.replace(small, "'a;touch'") in shown("--back"), shown("--back"))
    os.unlink(chosen)
    check("...and the session file is not handed to 0.18", all(w in back for w in ("state.db-wal", "state.db-shm"))
          and "state.db" not in fresh, back)


def turns():
    print("\n6. a chat turn")
    asked = []

    class Serve:
        def __init__(self):
            asked.append("serve")
            raise hermes_rpc.WSError("no serve in this test")
    keep, hermes_rpc.ServeSession = hermes_rpc.ServeSession, Serve
    try:
        hermes(LINE % "1.1.0", init=OLD_INIT % "1.1.0")
        job = {"state": "running", "text": "", "reply": "", "ok": False, "done": False}
        hermes_rpc.run_turn(job, {}, "hi", lambda: None)
        said = job["reply"]
        check("run_turn ends it before serve is asked", asked == [] and job["state"] == "done"
              and job["ok"] is False and not job["done"], (asked, job))
        check("the sentence: nothing was run, which version, how to get back",
              said.startswith("Nothing was run") and "1.1.0" in said and "0.18" in said
              and "./install.sh" in said and "Do not run hermes update" in said and "\n" not in said, said)
        check("no program was run for it", not ran())
        job = {"stop_requested": True, "stopped": True, "reply": "Stopped by you", "state": "done"}
        try:
            hermes_rpc.run_turn(job, {}, "hi", lambda: None)
        except hermes_rpc.WSError:
            pass
        check("a turn the owner stopped keeps its own ending", job["reply"] == "Stopped by you", job)
        for name, kw in (("0.18", dict(printed=LINE % "0.18.0", init=OLD_INIT % "0.18.0")),
                         ("a version nobody can read", dict(printed="hello"))):
            del asked[:]
            hermes(**kw)
            try:
                hermes_rpc.run_turn({"state": "running"}, {}, "hi", lambda: None)
            except hermes_rpc.WSError:
                pass
            check("%s goes on to serve, as today" % name, asked == ["serve"] and not ran(), asked)
        real = hv.refusal
        hv.refusal = lambda *a: 1 / 0
        try:
            check("a look-up that breaks costs no turn", hermes_rpc.wrong_hermes() == "")
        finally:
            hv.refusal = real
    finally:
        hermes_rpc.ServeSession = keep

    sys.path.insert(0, os.path.join(REPO, "tools", "tests", "lib"))
    import server_real
    done, woke, turned = [], [], []
    ns = {"time": time, "sys": sys, "traceback": traceback, "threading": threading, "hermes_rpc": hermes_rpc,
          "agent_idle_suspended": lambda: True, "agent_paused": lambda: False, "model_online": lambda: False,
          "agent_wake": lambda wait=True: (woke.append(1), False)[1], "load_chat": lambda s: turned.append(s) or {},
          "_finish_chat_job": lambda job, session: done.append(dict(job))}
    server_real.server_functions(["_chat_worker", "wrong_hermes"], ns)
    hermes(LINE % "1.1.0", init=OLD_INIT % "1.1.0")
    ns["_chat_worker"]({"id": "j", "status": ""}, "chat-a", "hi")
    check("the worker does not wake the model for it", woke == [] and turned == [], (woke, turned))
    check("...and the job is finished with that sentence", len(done) == 1 and done[0]["ok"] is False
          and done[0]["reply"] == said, done)
    hermes("hello")
    ns["_chat_worker"]({"id": "j", "status": ""}, "chat-a", "hi")
    check("an unknown version wakes it as before", woke == [1], woke)
    ns["hermes_rpc"] = None
    check("no serve client: that has its own sentence, not this one", ns["wrong_hermes"]() == "")


def route():
    print("\n7. POST /api/chat")
    src = open(os.path.join(DASH, "server.py"), encoding="utf-8").read()
    fns = {"_new_job", "_chat_inflight", "_chat_reserve", "_chat_release", "Handler", "session_hidden",
           "session_key", "_clear_awaiting_reply", "_lost_reply_due", "_lost_reply_row", "_new_message_id",
           "_hdr", "_content_length", "_parse_json_body", "wrong_hermes"}
    names = {"CHAT_JOBS", "_jobs_lock", "_chat_reserve_lock", "_chat_reserving", "CHAT_BUSY_REPLY", "SESSION_RE",
             "MAX_JSON_BODY", "PREWARM_SESSION", "DRAFT_SESSION", "HIDDEN_SESSIONS", "_CHAT_PROC_START",
             "LOST_REPLY_NOTICE"}
    body = [n for n in ast.parse(src).body
            if (isinstance(n, (ast.FunctionDef, ast.ClassDef)) and n.name in fns)
            or (isinstance(n, ast.Assign) and isinstance(n.targets[0], ast.Name) and n.targets[0].id in names)]
    stored, started = [], []
    ns = {"re": re, "json": json, "sys": sys, "time": time, "threading": threading, "uuid": uuid, "urllib": urllib,
          "BaseHTTPRequestHandler": object, "POST_ROUTES": {}, "agent_paused": lambda: False,
          "mlx_admission": lambda: (True, 0.0, 50.0), "access_preamble": lambda m: "", "hermes_rpc": hermes_rpc,
          "save_chat_update": lambda s, fn: (fn({"messages": []}), stored.append(s)),
          "note_user_activity": lambda: started.append("awake"),
          "_chat_worker": lambda job, session, prompt: started.append(session)}
    exec(compile(ast.Module(body=body, type_ignores=[]), "server.py", "exec"), ns)

    def post():
        out = {}

        class H(ns["Handler"]):
            def _guard(self):
                return True

            def _json(self, obj, status=200):
                out.update(body=obj, status=status)
        raw = json.dumps({"message": "hi", "session": "chat-a"}).encode()
        h = object.__new__(H)
        h.path, h.command, h.headers, h.rfile = "/api/chat", "POST", {"Content-Length": str(len(raw))}, io.BytesIO(raw)
        h.do_POST()
        time.sleep(0.05)
        return out

    hermes(LINE % "1.1.0", init=OLD_INIT % "1.1.0")
    got = post()
    check("refused as a pause is: a sentence, no job, nothing stored, no turn started",
          got["body"].get("ok") is False and "job" not in got["body"] and stored == [] and started == []
          and got["body"]["reply"].startswith("Nothing was run"), (got, stored, started))
    hermes("hello")
    got = post()
    check("an unknown version starts the turn", bool(got["body"].get("job")) and "chat-a" in started, (got, started))
    # the page takes a refusal without a job back out of the conversation
    page = open(os.path.join(DASH, "index.html"), encoding="utf-8").read()
    check("the page gives the text back for such an answer", "if(!d.ok){mine.remove();back();}" in page)


def environment_check(d):
    """No ~/.hermes/mlx-vlm-venv: what doctor says a model does then."""
    hub, dash = os.path.join(HOME, ".cache", "huggingface", "hub"), os.path.join(HOME, ".hermes", "dashboard")

    def model(mid, kind, tok):
        at = os.path.join(hub, "models--" + mid.replace("/", "--"), "snapshots", "a1")
        write(os.path.join(at, "config.json"), json.dumps({"model_type": kind}))
        write(os.path.join(at, "tokenizer_config.json"), json.dumps({"tokenizer_class": tok}))
        write(os.path.join(at, "model.safetensors"), "")
        return {"id": mid}
    rows = [model("a/plain", "qwen3_5", "Qwen2Tokenizer"), model("a/renamed", "mistral", "LlamaTokenizer"),
            model("a/new-tokenizer", "qwen3_5", "TokenizersBackend"), model("a/no-loader", "muse_glimmer", "X"),
            {"id": "a/not-here"}, "junk"]
    write(os.path.join(dash, "models.json"), json.dumps({"models": rows}))
    bin_, lm = os.path.join(TMP, "py3"), os.path.join(TMP, "lm")
    write(os.path.join(bin_, "python3"), '#!/bin/sh\nPYTHONPATH="%s" exec "%s" "$@"\n' % (lm, sys.executable), 0o755)
    keep, os.environ["PATH"] = os.environ["PATH"], bin_ + ":/usr/bin:/bin"
    os.makedirs(lm)
    try:
        r = d._chk_mlx_vlm() if d._mlx_lm_types() is None else {}
        if r:
            check("no environment and no mlx-lm: no model can run, and no talk of falling back", r["status"] == "warn"
                  and "no model can run" in r["detail"] and "slower" not in r["detail"]
                  and r["fix"] == "./install-mlx-vlm-venv.sh", r)
        else:
            print("  SKIP the Python this suite runs on has an mlx-lm of its own")
        write(os.path.join(lm, "mlx_lm", "__init__.py"), "raise SystemExit('imported')\n")
        write(os.path.join(lm, "mlx_lm", "models", "qwen3_5.py"), "")
        write(os.path.join(lm, "mlx_lm", "utils.py"), 'MODEL_REMAPPING = {\n    "mistral": "llama",\n}\n')
        r = d._chk_mlx_vlm()
        check("with an mlx-lm: the slower one, and which downloaded models it cannot load", r["status"] == "warn"
              and "slower" in r["detail"] and r["detail"].endswith("not these: new-tokenizer, no-loader"), r)
        os.makedirs(os.path.dirname(d.MLX_VLM_VENV_PY))
        write(d.MLX_VLM_VENV_PY, "")
        r = d._chk_mlx_vlm()
        check("an environment without mlx-vlm in it: models do not start", r["status"] == "warn"
              and "do not start" in r["detail"], r)
    finally:
        os.environ["PATH"] = keep


def doctor():
    print("\n8. doctor")
    spec = importlib.util.spec_from_file_location("doctor_ver", os.path.join(DASH, "doctor.py"))
    d = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(d)
    d.HOST = {"HERMES": BIN}
    for name, kw, want, part in (
            ("0.18 passes, with the line it printed", dict(printed=LINE % "0.18.0", init=OLD_INIT % "0.18.0"),
             "pass", "Hermes Agent v0.18.0 (2026.7.1)"),
            ("another version FAILs and names it", dict(printed=LINE % "1.1.0"), "fail", "Hermes Agent 1.1.0"),
            ("...also when only its files say so", dict(printed=LINE % "0.18.0", init=NEW_INIT, newer=True),
             "fail", "a newer Hermes Agent"),
            ("a version it cannot read WARNs", dict(printed="Hermes, development build"), "warn", "could not read a version"),
            ("odd output of a tree that says 0.18 passes", dict(printed="hello", init=OLD_INIT % "0.18.0"), "pass", "hello"),
            ("one that does not start FAILs, as before", dict(printed="Traceback", rc=1), "fail", "exit")):
        hermes(**kw)
        r = d._chk_hermes()
        check(name, r["status"] == want and part in r["detail"], r)
        if want == "fail" and "exit" not in part:
            check("...the fix is the way back, not an update", "./install.sh" in r["fix"]
                  and "do not run hermes update" in r["fix"], r)
    keep = os.environ["PATH"]
    first = os.path.join(TMP, "first", "hermes")
    os.environ["PATH"] = os.path.dirname(first) + ":/usr/bin:/bin"
    d.HOST = {"HERMES": first}          # as server.py finds it: first on PATH
    for name, mine, other, want, part in (
            ("0.18 where this app starts it, 1.1.0 first on PATH", "0.18.0", "1.1.0", "pass", "Hermes Agent v0.18.0"),
            ("1.1.0 where this app starts it, 0.18 first on PATH", "1.1.0", "0.18.0", "fail", "Hermes Agent 1.1.0"),
            ("0.18 only elsewhere on PATH", None, "0.18.0", "fail", "and this app starts ~/.local/bin/hermes"),
            ("1.1.0 only elsewhere", None, "1.1.0", "fail", "Hermes Agent 1.1.0")):
        hermes(LINE % (mine or "0"), init=OLD_INIT % (mine or "0"))
        if not mine:
            shutil.rmtree(os.path.join(HOME, ".local"))
        write(first, "#!/bin/sh\necho 'Hermes Agent v%s'\n" % other, 0o755)
        r, rc = d._chk_hermes(), {"ok": "pass"}.get(hv.look()[0], "fail")
        check(name + ": doctor says what install.sh says", r["status"] == want == rc and part in r["detail"], (r, hv.look()))
    src = read(os.path.join(DASH, "server.py"))
    src = src[src.index('HERMES = os.path.join(HOME, ".local"'):src.index("STARTED = time.time()")]
    for mine in (False, True):
        if mine:
            hermes(LINE % "0.18.0")
        got = {"os": os, "shutil": shutil, "HOME": HOME}
        exec(src, got)
        d.HOST = {}
        check("the dashboard's own calls use %s" % ("the one doctor judges, whatever is first on PATH" if mine else
              "one on PATH when there is none where this app starts it"),
              got["HERMES"] == d._hermes_bin() == (BIN if mine else first), (got["HERMES"], d._hermes_bin()))
    os.environ["PATH"] = keep
    d.HOST = {"HERMES": BIN}
    hermes(LINE % "1.1.0", init=OLD_INIT % "1.1.0")
    write(os.path.join(TREE, "tools", "approval.py"), "X = 1\n")
    d.HERMES_APPROVAL_SRC = os.path.join(TREE, "tools", "approval.py")
    r = d._chk_danger_patterns()
    check("the Trust patterns check blames the Hermes version, not this app", r["status"] == "warn"
          and "another version" in r["detail"] and "update Hermes Assistant" not in r["fix"], r)
    check("no check was added, so the documents' count stands", sum(c[0] == "hermes_agent" for c in d.CHECKS) == 1)
    environment_check(d)
    d.HERE = TMP
    check("without hermes_version.py doctor still answers", d._chk_hermes()["status"] == "warn", d._chk_hermes())


try:
    for part in (judging, words, turns, route, doctor):
        part()
except Exception as e:
    traceback.print_exc()
    check("the suite ran to the end", False, "%s: %s" % (type(e).__name__, e))
finally:
    shutil.rmtree(TMP, ignore_errors=True)
print("\nTESTS %d passed %d failed" % (PASSES[0], len(FAILS)))
sys.exit(1 if FAILS else 0)
