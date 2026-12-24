#!/usr/bin/env python3
"""Run GitHub's checks (.github/workflows/ci.yml) on this Mac, for no Actions minutes.

  tools/ci-local.py           the last commit, in a clean copy, as GitHub would get it
  tools/ci-local.py --here    this folder as it stands, uncommitted changes included
  tools/ci-local.py --quick   only the short checks (syntax, home paths, Swift), no tests

The short checks are the steps of ci.yml itself, read from the file, so the two
cannot drift apart. Then the unit tests, four parts beside each other: on the
oldest Python the repo supports with an EMPTY home folder and ci.yml's own list of
allowed skips (what a fresh runner has), and on the newest Python here with your
own home folder, where the checks that need the installed model software run too.
Nothing is pushed and no window opens. Ctrl-C stops everything it started."""
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PARTS = 2                       # per Python; two Pythons: four at once
OLD, NEW = ("3.12",), ("3.14", "3.13")
SHORT_JOBS = ("static-checks", "swift-typecheck")
RUNNING = []


def job(ci, name):
    m = re.search(r"(?ms)^  %s:\n(.*?)(?=^  \S|\Z)" % re.escape(name), ci)
    if not m:
        sys.exit("ci.yml has no job %s" % name)
    return m.group(1)


def steps(block):
    """(name, script) of every `run: |` step of one job."""
    out = []
    for s in re.split(r"(?m)^      - ", block)[1:]:
        name = re.match(r"name: (.*)", s)
        run = re.search(r"(?m)^        run: \|\n((?:          .*\n|\s*\n)+)", s + "\n")
        if name and run:
            out.append((name.group(1).strip(), re.sub(r"(?m)^          ", "", run.group(1))))
    return out


def allowed_skips(ci):
    m = re.search(r"HERMES_TESTS_EXPECTED_SKIPS: \|\n((?:[ ]{12}\S.*\n)+)", ci)
    if not m:
        sys.exit("ci.yml has no list of allowed skips")
    return "\n".join(ln.strip() for ln in m.group(1).splitlines())


def python(versions):
    for v in versions:
        p = shutil.which("python" + v)
        if p:
            return v, os.path.realpath(p)
    return None, None


def start(cmd, cwd, env, log):
    p = subprocess.Popen(cmd, cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=open(log, "w"),
                         stderr=subprocess.STDOUT, start_new_session=True)
    RUNNING.append(p)
    return p


def stop(*_):
    for p in RUNNING:
        if p.poll() is None:
            try:
                os.killpg(p.pid, signal.SIGTERM)
            except OSError:
                pass
    print("\nstopped")
    os._exit(130)


def tail(log, n=25):
    with open(log, errors="replace") as f:
        return "".join("    " + ln for ln in f.readlines()[-n:])


def main(argv):
    unknown = [a for a in argv if a not in ("--here", "--quick")]
    if unknown:
        print(__doc__)
        return 0 if unknown[0] in ("-h", "--help") else 2
    t0 = time.time()
    signal.signal(signal.SIGINT, stop)
    signal.signal(signal.SIGTERM, stop)
    tmp = tempfile.mkdtemp(prefix="hermes-ci-")
    sha = subprocess.run(["git", "-C", REPO, "rev-parse", "--short", "HEAD"], capture_output=True, text=True).stdout.strip()
    if "--here" in argv:
        tree, what = REPO, "this folder as it stands"
    else:
        tree, what = os.path.join(tmp, "tree"), "commit " + sha
        subprocess.run(["git", "clone", "-q", "--no-hardlinks", REPO, tree], check=True)
        dirty = subprocess.run(["git", "-C", REPO, "status", "--porcelain"], capture_output=True, text=True).stdout
        if dirty.strip():
            print("Changes that are not committed are NOT checked (use --here for them).")
    print("Checking %s. Logs: %s" % (what, tmp), flush=True)
    if shutil.which("caffeinate"):              # the Mac may not nap in the middle; ends with this program
        subprocess.Popen(["caffeinate", "-is", "-w", str(os.getpid())])
    with open(os.path.join(tree, ".github", "workflows", "ci.yml")) as f:
        ci = f.read()

    old, oldpy = python(OLD)
    new, newpy = python(NEW)
    if not oldpy:
        print("Python %s is not installed, and ci.yml's tests need it" % OLD[0])
        return 1
    env = dict(os.environ, CI="true", PYTHONPYCACHEPREFIX=os.path.join(tmp, "pyc"))
    for k in ("SHARD", "FAIL_ON_SKIP", "EXPECTED_SKIPS", "STRICT"):     # each part gets its own, below
        env.pop("HERMES_TESTS_" + k, None)

    def on(py):                                 # `python3` is this one
        d = os.path.join(tmp, "bin-" + re.sub(r"\W", "", os.path.basename(py)))
        if not os.path.isdir(d):
            os.mkdir(d)
            for n in ("python3", "python"):
                with open(os.path.join(d, n), "w") as f:
                    f.write('#!/bin/sh\nexec "%s" "$@"\n' % py)
                os.chmod(os.path.join(d, n), 0o755)
        return d + os.pathsep + env["PATH"]

    failed = []
    for j in SHORT_JOBS:
        for i, (name, script) in enumerate(steps(job(ci, j))):
            log = os.path.join(tmp, "%s-%d.log" % (j, i))
            rc = start(["bash", "-e", "-c", script], tree, dict(env, PATH=on(oldpy)), log).wait()
            print("  %s  %s" % ("ok  " if rc == 0 else "FAIL", name), flush=True)
            if rc:
                failed.append(name)
                print(tail(log))
    if "--quick" in argv or failed:
        if failed and "--quick" not in argv:
            print("The tests were not started: fix these first.")
        return finish(failed, t0, tmp, what)

    strict = dict(HERMES_TESTS_STRICT="1")
    fresh = dict(strict, HERMES_TESTS_FAIL_ON_SKIP="1", HERMES_TESTS_EXPECTED_SKIPS=allowed_skips(ci))
    runs = []
    for label, py, extra, empty in (("Python %s, as on GitHub" % old, oldpy, fresh, True),
                                    ("Python %s, on this Mac" % new, newpy, strict, False)):
        if not py:
            print("  --    no newer Python than %s here: the second run is left out" % old)
            continue
        for i in range(1, PARTS + 1):
            e = dict(env, PATH=on(py), HERMES_TESTS_SHARD="%d/%d" % (i, PARTS), **extra)
            if empty:
                e["HOME"] = os.path.join(tmp, "home%d" % i)
                os.mkdir(e["HOME"])
            log = os.path.join(tmp, "unit-%s-%d.log" % (re.sub(r"\W", "", old if empty else new), i))
            runs.append(("Tests, %s, part %d of %d" % (label, i, PARTS), log, time.time(),
                         start(["bash", "tools/tests/run.sh", "unit"], tree, e, log)))
    print("  ...   %d test parts are running" % len(runs), flush=True)
    while runs:
        for r in list(runs):
            name, log, at, p = r
            if p.poll() is None:
                continue
            runs.remove(r)
            with open(log, errors="replace") as f:
                text = f.read()
            total = re.search(r"(?m)^ +TOTAL +(\d+) +(\d+) +(\d+)", text)
            ok = p.returncode == 0 and total and int(total.group(1)) > 0
            print("  %s  %s: %s, %d min" % ("ok  " if ok else "FAIL", name, "%s passed, %s failed, %s skipped" % total.groups()
                                            if total else "no result", round((time.time() - at) / 60)), flush=True)
            if not ok:
                failed.append(name)
                why = re.findall(r"(?m)^FAILED: .*|^!! .*", text)
                print("\n".join("    " + w for w in why) if why else tail(log))
        time.sleep(0.5)
    return finish(failed, t0, tmp, what)


def finish(failed, t0, tmp, what):
    mins = max(1, round((time.time() - t0) / 60))
    if failed:
        print("\nFAILED for %s after %d min: %s\nLogs are kept in %s" % (what, mins, "; ".join(failed), tmp))
        return 1
    print("\nAll good: %s passed, %d min." % (what, mins))
    shutil.rmtree(tmp, ignore_errors=True)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
