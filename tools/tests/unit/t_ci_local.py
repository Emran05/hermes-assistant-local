#!/usr/bin/env python3
"""tools/ci-local.py runs ci.yml's own steps on this Mac, and ci.yml spends no
Actions minutes in a private repository. A tiny repository with a stand-in
run.sh; nothing here runs the real tier."""
import os
import re
import shutil
import subprocess
import sys
import tempfile

REPO = os.environ.get("HERMES_REPO") or os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
SCRIPT = os.path.join(REPO, "tools", "ci-local.py")
CI = open(os.path.join(REPO, ".github", "workflows", "ci.yml")).read()
P = [0, 0]


def check(name, cond, extra=""):
    P[0 if cond else 1] += 1
    print("  %s %s%s" % ("ok  " if cond else "FAIL", name, "" if cond else "  -- " + str(extra)[-600:]))


print("1. ci.yml")
jobs = re.findall(r"(?ms)^  ([\w-]+):\n(.*?)(?=^  [\w-]+:\n|\Z)", CI.split("\njobs:\n", 1)[1])
RULE = "    if: ${{ !github.event.repository.private || github.event_name == 'workflow_dispatch' }}\n"
check("every job is skipped in a private repository unless started by hand", len(jobs) == 3 and all(RULE in b for _, b in jobs), [n for n, b in jobs if RULE not in b])
check("...and it can be started by hand", re.search(r"(?m)^  workflow_dispatch:", CI))
check("a push, a pull request and a release still trigger it", all(re.search(r"(?m)^  %s:" % k, CI) for k in ("push", "pull_request", "workflow_call")))

sys.path.insert(0, os.path.dirname(SCRIPT))
import importlib.util
spec = importlib.util.spec_from_file_location("ci_local", SCRIPT)
sys.dont_write_bytecode = True
M = importlib.util.module_from_spec(spec)
spec.loader.exec_module(M)
for j in M.SHORT_JOBS:
    got, want = [n for n, _ in M.steps(M.job(CI, j))], M.job(CI, j).count("        run: ")
    check("%s: every run step is found" % j, len(got) == want > 0, (got, want))
check("the unit job is one run.sh, which ci-local starts itself", "tools/tests/run.sh unit" in M.job(CI, "unit-tests"))
check("the allowed skips are ci.yml's", "t_muse_reader.py: no mlx-vlm venv" in M.allowed_skips(CI).splitlines())
check("no step needs a newer bash than macOS has", not re.search(r"\b(mapfile|readarray|declare -A)\b", CI))

print("2. a run")
TMP = tempfile.mkdtemp(prefix="t-ci-local-")
R, BIN = os.path.join(TMP, "repo"), os.path.join(TMP, "bin")
for d in ("tools/tests", ".github/workflows"):
    os.makedirs(os.path.join(R, d))
os.mkdir(BIN)
for v in ("3.12", "3.14"):              # both Pythons exist, whatever this machine has
    os.symlink(sys.executable, os.path.join(BIN, "python" + v))
with open(os.path.join(BIN, "caffeinate"), "w") as f:
    f.write("#!/bin/sh\nexit 0\n")
os.chmod(os.path.join(BIN, "caffeinate"), 0o755)
shutil.copy(SCRIPT, os.path.join(R, "tools"))


def write(p, t):
    with open(os.path.join(R, p), "w") as f:
        f.write(t)


write(".github/workflows/ci.yml", """name: CI
on:
  push:
jobs:
  static-checks:
    steps:
      - uses: actions/checkout@v4
      - name: The word is good
        run: |
          set -euo pipefail
          grep -q good word.txt
  unit-tests:
    steps:
      - name: Run
        env:
          HERMES_TESTS_EXPECTED_SKIPS: |
            t_x.py: none here
        run: |
          tools/tests/run.sh unit
  swift-typecheck:
    steps:
      - name: Types
        run: |
          true
""")
write("tools/tests/run.sh", """echo "$HERMES_TESTS_SHARD|$HOME|${HERMES_TESTS_FAIL_ON_SKIP:-}|${HERMES_TESTS_EXPECTED_SKIPS:-}|${HERMES_TESTS_STRICT:-}|$PWD" >> "$SEEN"
if grep -q broken word.txt && [ "$HERMES_TESTS_SHARD" = 2/2 ]; then
  echo "         TOTAL        3      1      0"; echo "FAILED: unit/t_y.py"; exit 1; fi
echo "         TOTAL        4      0      0"
""")
write("word.txt", "good\n")
GENV = dict(os.environ, GIT_CONFIG_GLOBAL="/dev/null", GIT_CONFIG_SYSTEM="/dev/null")


def git(*a):
    subprocess.run(["git", "-C", R, "-c", "user.name=t", "-c", "user.email=t@example.invalid"] + list(a), check=True, env=GENV, capture_output=True)


git("init", "-q")
git("add", ".")
git("commit", "-qm", "one")
N = [0]


def run(*a):
    N[0] += 1
    seen = os.path.join(TMP, "seen%d" % N[0])
    open(seen, "w").close()
    p = subprocess.run([sys.executable, os.path.join(R, "tools", "ci-local.py")] + list(a), capture_output=True, text=True, timeout=120,
                       env=dict(GENV, SEEN=seen, PATH=BIN + os.pathsep + os.environ["PATH"], TMPDIR=TMP))
    return p.returncode, p.stdout + p.stderr, sorted(ln.split("|") for ln in open(seen).read().splitlines())


rc, out, seen = run()
check("a good commit passes", rc == 0 and "All good: commit " in out, out)
check("four parts ran, two for each Python", [s[0] for s in seen] == ["1/2", "1/2", "2/2", "2/2"], seen)
fresh = [s for s in seen if s[2] == "1"]
own = [s for s in seen if s[2] != "1"]
check("one Python has an empty home and the skip list", len(fresh) == 2 and all(s[1].startswith(os.path.realpath(TMP)) or s[1].startswith(TMP) for s in fresh)
      and all(s[3] == "t_x.py: none here" for s in fresh) and fresh[0][1] != fresh[1][1], seen)
check("...the other this Mac's own home, and every part needs the offline guard", len(own) == 2 and all(s[1] == os.environ.get("HOME") for s in own)
      and all(s[4] == "1" for s in seen), seen)
check("it ran in a copy, and the copy is gone", all(s[5] != R and not os.path.exists(s[5]) for s in seen), seen)
write("word.txt", "bad\n")
rc, out, seen = run()
check("a change that is not committed is not checked, and that is said", rc == 0 and "NOT checked" in out, out)
rc, out, seen = run("--here")
check("--here checks it: the failing step is named, and no test is started", rc == 1 and "FAIL  The word is good" in out and not seen, out)
write("word.txt", "good but broken\n")
rc, out, seen = run("--here", "--quick")
check("--quick runs no test", rc == 0 and not seen, out)
rc, out, seen = run("--here")
check("a failing test fails the run and is named", rc == 1 and "FAILED: unit/t_y.py" in out and out.count("3 passed, 1 failed") == 2, out)
check("...and its logs are kept", os.path.isdir((re.findall(r"Logs are kept in (\S+)", out) or ["-"])[0]), out)
rc, out, seen = run("--what")
check("an unknown option explains itself and runs nothing", rc == 2 and not seen and "--quick" in out, out)
shutil.rmtree(TMP, ignore_errors=True)
print("\nTESTS %d passed %d failed" % tuple(P))
sys.exit(1 if P[1] else 0)
