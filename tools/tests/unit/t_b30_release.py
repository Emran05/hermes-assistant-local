#!/usr/bin/env python3
"""Regression test for B30 (docs/audits/2026-10-08-codebase-audit.md) and for the
way public releases are made since 1.4.0.

tools/release.sh ran its checks, THEN `git add -A` (shipping any untracked
file, unchecked), pushed main to origin and public, and only then found out
whether the tag already existed. release.yml built and published any tag
without a CI gate, and `git push public main` published every local commit.

public now gets ONE commit per release: the release commit's tree without
tools/public-exclude.txt's paths, on top of the old public/main, under a
noreply address. This drives the REAL script (or $T_B30_SCRIPT) inside throwaway
repos whose `origin` and `public` remotes are local bare repositories, with `gh`
and `sleep` shimmed on PATH and a throwaway HOME/git config — nothing here can
reach GitHub or the owner's repo. It asserts that:
  * only the index ships (untracked files and unstaged edits stay behind);
  * public gets exactly that one commit and not one object of private history;
  * every refusal — home path, never-publish path, address or private word in
    what would be published, an address that is not noreply, a list line that
    names nothing, an unknown public/main, an existing tag, a failing unit tier,
    no confirmation — happens BEFORE any push and leaves HEAD, the index and
    both remotes exactly as they were, and no private word is ever printed;
  * tags are a second step that needs CI to have passed, name each remote's own
    commit, and can be run again after half of it failed;
  * the two remotes are the right ones, however their addresses are written, and
    that is looked at again right before anything is pushed or tagged;
  * new and changed binary files are listed before the question;
  * --fresh-history alone may force, only public's main, only over the exact old
    commit it showed, after a sentence of its own, and lists what still holds the
    old history; the next release goes on top of the new root;
  * a remote that moves while the tests run stops it before the commit, and what
    a refused push leaves behind can be finished, or done again with nothing staged;
  * the script's own scan passes over this repository's files as they are now;
  * the script's home-path regex is CI's, and release.yml runs ci.yml as a
    required job with no ${{ }} step outputs interpolated into run: scripts.
"""
import os
import pty
import re
import shutil
import subprocess
import sys
import tempfile

_HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get("HERMES_REPO") or os.path.dirname(
    os.path.dirname(os.path.dirname(_HERE)))
SCRIPT = os.environ.get("T_B30_SCRIPT") or os.path.join(REPO, "tools", "release.sh")
CHECKER = os.path.join(REPO, "tools", "tests", "lib", "check_inline_scripts.py")
LIST = os.path.join(REPO, "tools", "public-exclude.txt")
CI_YML = os.path.join(REPO, ".github", "workflows", "ci.yml")
REL_YML = os.path.join(REPO, ".github", "workflows", "release.yml")

FAILS = []
PASSES = [0]
HOMEP = "/" + "Users" + "/" + "somebody"     # built, so this file never matches CI's grep
ADDR = "somebody" + "@" + "gmail.com"         # built, for the address scan of a real release
NOREPLY = "4242+octo@users.noreply.github.com"


def check(name, cond, extra=""):
    if cond:
        PASSES[0] += 1
        print("  ok   %s" % name)
    else:
        FAILS.append(name)
        print("  FAIL %s\n    | %s" % (name, str(extra)[-1500:].replace("\n", "\n    | ")))


TMP = tempfile.mkdtemp(prefix="t-b30-")
SHIMS = os.path.join(TMP, "bin")
os.makedirs(SHIMS)
GH_LOG = os.path.join(TMP, "gh.log")
CI_STATE = os.path.join(TMP, "ci-state")
open(CI_STATE, "w").close()
RELEASES = os.path.join(TMP, "releases")      # what GitHub says its releases are
open(RELEASES, "w").close()
for name, body in (
        # the CI run of a commit is what the file CI_STATE says ("" = none found)
        ("gh", "#!/bin/sh\necho \"gh $*\" >> \"%s\"\n"
               "[ -z \"$T_B30_GH\" ] || sh -c \"$T_B30_GH\"\n"       # what happens while CI is asked
               "case \"$*\" in *\"--workflow CI\"*) cat \"%s\";;\n"
               "\"api repos/example/not-a-repo/releases \"*) cat \"%s\" || exit 1;; esac\nexit 0\n"
               % (GH_LOG, CI_STATE, RELEASES)),
        ("sleep", "#!/bin/sh\nexit 0\n")):
    p = os.path.join(SHIMS, name)
    with open(p, "w") as f:
        f.write(body)
    os.chmod(p, 0o755)
GITCONFIG = os.path.join(TMP, "gitconfig")
with open(GITCONFIG, "w") as f:
    f.write("[user]\n\tname = Release Test\n\temail = release-test@example.invalid\n"
            "[release]\n\tpublicEmail = %s\n\tpublicName = Octo\n"
            "[push]\n\tfollowTags = true\n"      # a setting that would push tags along
            "[init]\n\tdefaultBranch = main\n[advice]\n\tdetachedHead = false\n" % NOREPLY)
HOME = os.path.join(TMP, "home")
os.makedirs(HOME)

ENV = dict(os.environ)
for k in list(ENV):
    if k.startswith("GIT_") or k in ("HERMES_REPO", "RELEASE_CONFIRM", "HERMES_RELEASE_WORDS"):
        ENV.pop(k)
ENV.update({"HOME": HOME, "GIT_CONFIG_GLOBAL": GITCONFIG, "GIT_CONFIG_NOSYSTEM": "1",
            # a stray HERMES_REPO (run.sh exports the real repo's) must not
            # redirect the candidate's checks — release.sh pins it itself
            "HERMES_REPO": REPO,
            "PATH": SHIMS + os.pathsep + os.environ.get("PATH", ""),
            "GIT_ALLOW_PROTOCOL": "file",       # an address of GitHub below is only read
            "HERMES_PUBLIC_REPO": "example/not-a-repo"})


def git(cwd, *args, check_rc=True):
    p = subprocess.run(["git", "-C", cwd] + list(args), env=ENV, capture_output=True,
                       text=True, timeout=60)
    if check_rc and p.returncode != 0:
        raise RuntimeError("git %s: %s" % (" ".join(args), p.stderr))
    return p.stdout.strip()


def write(root, rel, text, mode=None):
    p = os.path.join(root, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w") as f:
        f.write(text)
    if mode:
        os.chmod(p, mode)


RUNSH = """#!/usr/bin/env bash
# stand-in for the unit tier: fails when the tree it runs in carries a marker file
cd "$(dirname "$0")/../.."
if [ -f unit-tier-fails ]; then echo "FAILED: unit/t_fake.py"; exit 1; fi
[ -z "${T_B30_MEANWHILE:-}" ] || sh -c "$T_B30_MEANWHILE" >/dev/null 2>&1   # what happens during the long tier
[ -e docs/NEEDS-YOU.md ] && { echo "FAILED: ran on the private tree"; exit 1; }
echo "         TOTAL                         5      0      0"
echo "all green"
"""


def make_repo(name):
    root = os.path.join(TMP, name)
    work = os.path.join(root, "work")
    os.makedirs(work)
    for bare in ("origin.git", "public.git"):
        subprocess.run(["git", "init", "-q", "--bare", "-b", "main", os.path.join(root, bare)],
                       env=ENV, check=True)
    git(work, "init", "-q", "-b", "main")
    shutil.copy(SCRIPT, _mk(work, "tools/release.sh"))
    os.chmod(os.path.join(work, "tools", "release.sh"), 0o755)
    shutil.copy(CHECKER, _mk(work, "tools/tests/lib/check_inline_scripts.py"))
    write(work, "tools/tests/run.sh", RUNSH, 0o755)
    write(work, "VERSION", "1.0.0\n")
    write(work, "CHANGELOG.md", "# Changelog\n\n## [1.0.0]\n\n- first\n")
    write(work, "dashboard/app.py", "X = 1\n")
    write(work, "dashboard/app.js", "var x = 1;\n")
    write(work, "dashboard/index.html", "<!doctype html>\n<script>\nvar a = 1;\n</script>\n")
    write(work, "install.sh", "#!/bin/sh\necho hi\n", 0o755)
    write(work, ".gitignore", "*.pyc\n__pycache__/\n")
    write(work, "tools/public-exclude.txt",
          "# not for the public\n\n.claude/\ndocs/NEEDS-YOU.md\n")
    write(work, ".claude/settings.json", "{}\n")
    write(work, ".claude/skills/x/SKILL.md", "a skill\n")
    write(work, "docs/NEEDS-YOU.md", "ask %s about it\n" % ADDR)
    write(work, "docs/guide.md", "a guide\n")
    git(work, "add", "-A")
    git(work, "commit", "-q", "-m", "1.0.0")
    git(work, "tag", "v1.0.0")
    for r in ("origin", "public"):
        git(work, "remote", "add", r, os.path.join(root, r + ".git"))
    git(work, "push", "-q", "origin", "main", "v1.0.0")
    # what a release leaves behind: public has one commit of its own, no history
    git(work, "rm", "-rq", "--cached", ".claude", "docs/NEEDS-YOU.md")
    tree = git(work, "write-tree")
    git(work, "reset", "-q")
    first = git(work, "commit-tree", tree, "-m", "1.0.0")
    git(work, "push", "-q", "public", first + ":refs/heads/main", first + ":refs/tags/v1.0.0")
    return work, os.path.join(root, "origin.git"), os.path.join(root, "public.git")


def _mk(work, rel):
    p = os.path.join(work, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    return p


def stage_release(work, version="1.0.1"):
    write(work, "VERSION", version + "\n")
    with open(os.path.join(work, "CHANGELOG.md"), "a") as f:
        f.write("\n## [%s]\n\n- second\n" % version)
    write(work, "dashboard/app.py", "X = 2\n")
    git(work, "add", "VERSION", "CHANGELOG.md", "dashboard/app.py")


def run_script(work, args, confirm=None, words=None, extra=None, meanwhile=None):
    env = dict(ENV)
    if meanwhile and confirm:                  # only in the run that would publish
        env["T_B30_MEANWHILE"] = meanwhile
    if confirm is not None:
        env["RELEASE_CONFIRM"] = confirm
    if words is not None:
        env["HERMES_RELEASE_WORDS"] = words
    env.update(extra or {})
    p = subprocess.run(["bash", os.path.join(work, "tools", "release.sh")] + args,
                       input="The body line.\n", env=env, capture_output=True, text=True,
                       timeout=300, cwd=work, start_new_session=True)   # no /dev/tty
    return p.returncode, p.stdout + p.stderr


def run_release(work, version="1.0.1", title=None, opts=(), confirm=True, **kw):
    """confirm=True: look first (a run without a terminal says the token), then
    run again with it, as somebody without a terminal would."""
    args = list(opts) + [version, title or "%s: test release" % version]
    rc, out = run_script(work, args, **kw)
    m = re.search(r"RELEASE_CONFIRM=(\S+)$", out, re.M)
    if confirm is True and m and "--dry-run" not in opts:
        rc, out = run_script(work, args, confirm=m.group(1), **kw)
    return rc, out


def snapshot(work, origin, public):
    return {
        "head": git(work, "rev-parse", "HEAD"),
        "index": git(work, "write-tree"),
        "origin": git(origin, "rev-parse", "main"),
        "public": git(public, "rev-parse", "main"),
        "origin_tags": git(origin, "tag"),
        "public_tags": git(public, "tag"),
        "local_tags": git(work, "tag"),
    }


def refused(label, work, origin, public, before, rc, out, want=None):
    after = snapshot(work, origin, public)
    check("[%s] refused (non-zero exit)" % label, rc != 0, out)
    if want:
        check("[%s] says why (%s)" % (label, want), want in out, out)
    check("[%s] nothing pushed: origin main and tags unchanged" % label,
          after["origin"] == before["origin"] and after["origin_tags"] == before["origin_tags"], out)
    check("[%s] nothing pushed: public main and tags unchanged" % label,
          after["public"] == before["public"] and after["public_tags"] == before["public_tags"], out)
    check("[%s] HEAD, the index and local tags are untouched" % label,
          after["head"] == before["head"] and after["index"] == before["index"]
          and after["local_tags"] == before["local_tags"], out)


print("\n1. the happy path: one public commit, exactly the index, no private history")
work, origin, public = make_repo("happy")
write(work, "docs/guide.md", "written at %s/Desktop\n" % HOMEP)
git(work, "commit", "-qam", "private work, from %s" % ADDR)      # stays private
write(work, "docs/guide.md", "a better guide\n")
git(work, "commit", "-qam", "tidy")
git(work, "tag", "-a", "my-note", "-m", "private")               # push.followTags would push it
stage_release(work)
write(work, "notes-private.txt", "my notes from %s/Desktop\n" % HOMEP)     # untracked
write(work, "dashboard/app.js", "var x = 2;  // unstaged edit\n")          # unstaged
staged = sorted(git(work, "diff", "--cached", "--name-only").split())
was = git(public, "rev-parse", "main")
before = snapshot(work, origin, public)

rc, out = run_release(work, opts=["--dry-run"])
check("a dry run goes through every check", rc == 0 and "preflight ok" in out and "scan ok" in out
      and "dry run: nothing was committed, pushed or tagged" in out, out)
check("a dry run changes nothing anywhere", snapshot(work, origin, public) == before, out)
check("it shows the files, the size, the message, the author and what is left out",
      all(x in out for x in ("M\tVERSION", "M\tdocs/guide.md", "files changed", "the whole tree: ", " MB",
                             "| 1.0.1: test release", "| The body line.", "Octo <%s>" % NOREPLY,
                             "left out: .claude/ docs/NEEDS-YOU.md")), out)
check("...and that origin gets the private commits", "origin (private) would receive 3 commit(s)" in out, out)

rc, out = run_release(work)
check("the release succeeds", rc == 0, out)
head = git(work, "rev-parse", "HEAD")
pub = git(public, "rev-parse", "main")
check("origin main is the release commit", git(origin, "rev-parse", "main") == head, out)
check("public main is ONE new commit on the old public main",
      pub != head and git(public, "rev-list", "--parents", "main").splitlines()[0] == "%s %s" % (pub, was), out)
have = git(public, "rev-list", "--all").split()
check("public has no private commit", sorted(have) == sorted([pub, was]), have)
objs = git(public, "cat-file", "--batch-all-objects", "--batch-check").splitlines()
check("...not even as a loose object", len([o for o in objs if " commit " in o]) == 2, objs)
check("public has no blob of a file that is left out",
      git(work, "rev-parse", "HEAD:docs/NEEDS-YOU.md") not in "\n".join(objs)
      and git(work, "rev-parse", "HEAD:.claude/settings.json") not in "\n".join(objs), objs)
priv_files = git(work, "ls-tree", "-r", "HEAD").splitlines()
want = [ln for ln in priv_files if not ln.split("\t")[1].startswith((".claude/", "docs/NEEDS-YOU.md"))]
check("the public tree is the release's tree without them",
      git(public, "ls-tree", "-r", "main").splitlines() == want and len(want) == len(priv_files) - 3, want)
check("author and committer in public are the noreply address, in UTC",
      git(public, "log", "-1", "--format=%an %ae %cn %ce %ai", "main").startswith(
          "Octo %s Octo %s " % (NOREPLY, NOREPLY))
      and git(public, "log", "-1", "--format=%ai %ci", "main").count("+0000") == 2, out)
check("title and body are the message of both commits",
      git(work, "log", "-1", "--format=%s%n%b") == git(public, "log", "-1", "--format=%s%n%b", "main")
      == "1.0.1: test release\nThe body line.", out)
check("no tag was pushed or made (push.followTags is on here)",
      git(origin, "tag") == "v1.0.0" and git(public, "tag") == "v1.0.0"
      and git(work, "tag") == "my-note\nv1.0.0", out)
check("it says to wait for CI and what comes next",
      "Wait for CI" in out and pub in out and "tools/release.sh --tag 1.0.1" in out, out)
check("...and warns there of pushing the tag by hand",
      out[out.find("Wait for CI"):].count("WARNING: never push tag v1.0.1 to public by hand") == 1, out)
shipped = sorted(git(work, "show", "--name-only", "--format=", "HEAD").split())
check("the commit holds exactly the staged files", shipped == staged, "%r vs %r" % (shipped, staged))
check("an untracked file and an unstaged edit did not ship (no `git add -A`)",
      "notes-private.txt" not in git(public, "ls-tree", "-r", "--name-only", "main")
      and git(public, "show", "main:dashboard/app.js") == "var x = 1;", out)
check("both are still in the working tree, untouched",
      os.path.exists(os.path.join(work, "notes-private.txt"))
      and "unstaged edit" in open(os.path.join(work, "dashboard/app.js")).read(), out)
check("no worktree is left", len(git(work, "worktree", "list").splitlines()) == 1)


def ci(text):
    with open(CI_STATE, "w") as f:
        f.write(text)


print("\n2. the second step: the tags")
before = snapshot(work, origin, public)
for state, want in (("", "could not see a CI run"), ("in_progress \n", "still running"),
                    ("completed failure\n", "CI did not pass")):
    ci(state)
    rc, out = run_script(work, ["--tag", "1.0.1"])
    refused("--tag, CI says %r" % state.strip(), work, origin, public, before, rc, out, want)
    check("[--tag, CI says %r] warns of pushing the tag by hand, first of all" % state.strip(),
          out.startswith("WARNING: never push tag v1.0.1 to public by hand"), out)
check("CI was asked about the public commit", "--commit %s" % pub in open(GH_LOG).read(), open(GH_LOG).read())
rc, out = run_script(work, ["--tag", "9.9.9"])
refused("--tag for a release never made here", work, origin, public, before, rc, out, "has not made release 9.9.9")
ci("completed success\n")
rc, out = run_script(work, ["--tag", "--dry-run", "1.0.1"])
check("--tag --dry-run names both commits and changes nothing",
      rc == 0 and head in out and pub in out and snapshot(work, origin, public) == before, out)
check("...and warns of pushing the private tag to public by hand",
      out.count("WARNING: never push tag v1.0.1 to public by hand") == 1 and "PRIVATE commit" in out, out)
git(work, "remote", "set-url", "--push", "public", origin)
rc, out = run_script(work, ["--tag", "1.0.1"])
git(work, "config", "--unset", "remote.public.pushurl")
refused("--tag, public's push address changed since step 1", work, origin, public, before, rc, out,
        "origin and public are the same repository")
check("...with the warning too", "WARNING: never push tag v1.0.1" in out, out)
rc, out = run_script(work, ["--tag", "1.0.1"],
                     extra={"T_B30_GH": "git -C '%s' remote set-url --push public '%s'" % (work, origin)})
git(work, "config", "--unset", "remote.public.pushurl")
refused("--tag, public's push address changes while CI is asked", work, origin, public, before, rc, out,
        "origin and public are the same repository")
hook = os.path.join(public, "hooks", "pre-receive")
write(public, "hooks/pre-receive", "#!/bin/sh\nexit 1\n", 0o755)
rc, out = run_script(work, ["--tag", "1.0.1"])
check("public refuses the tag: said, and origin has its tag",
      rc != 0 and "PUBLIC tag push rejected" in out and "v1.0.1" in git(origin, "tag"), out)
os.remove(hook)
rc, out = run_script(work, ["--tag", "1.0.1"])
check("run again, it does what is left", rc == 0 and "origin already has tag v1.0.1" in out, out)
check("the tag on public is the public commit itself (no tag object with an address)",
      git(public, "rev-parse", "refs/tags/v1.0.1") == pub, out)
check("the tag on origin is the private commit", git(origin, "rev-parse", "v1.0.1^{commit}") == head, out)
check("public still has only its own commits", len(git(public, "rev-list", "--all").split()) == 2)
check("the release workflow was watched (gh shim called)",
      "run list -R example/not-a-repo --workflow Release" in open(GH_LOG).read(), out)

stage_release(work, "1.0.2")
rc, out = run_release(work, "1.0.2")
check("the next release goes on top of this one",
      rc == 0 and git(public, "rev-parse", "main^") == pub, out)
ci("")
rc, out = run_script(work, ["--tag", "--ci-seen", "1.0.2"])
check("--ci-seen tags without asking gh about CI", rc == 0 and "v1.0.2" in git(public, "tag"), out)

print("\n3. refusals happen before any push")
work, origin, public = make_repo("nothing")
rc, out = run_release(work)
check("[nothing staged] refused", rc != 0 and "nothing is staged" in out, out)


def case(label, want, prepare=None, version="1.0.1", stage="1.0.1", gone=(), **kw):
    """one refusal in a repository of its own; `prepare` runs with 1.0.1 staged"""
    work, origin, public = make_repo(re.sub(r"\W+", "-", label))
    stage_release(work, stage)
    if prepare:
        prepare(work, origin, public)
    before = snapshot(work, origin, public)
    rc, out = run_release(work, version, **kw)
    refused(label, work, origin, public, before, rc, out, want)
    for w in gone:
        check("[%s] does not print it" % label, w.lower() not in out.lower(), out)
    return out


def add(rel, text):
    def go(work, origin, public):
        write(work, rel, text)
        git(work, "add", "-f", rel)
    return go


def add_raw(rel, data):
    def go(work, origin, public):
        with open(_mk(work, rel), "wb") as f:
            f.write(data)
        git(work, "add", "-f", rel)
    return go


case("tag on public", "already exists on public", lambda w, o, p: git(p, "tag", "v1.0.1", "main"))
case("tag on origin", "already exists on origin", lambda w, o, p: git(o, "tag", "v1.0.1", "main"))
case("tag exists locally", "already exists locally", lambda w, o, p: git(w, "tag", "v1.0.1"))
case("home path in the staged tree", "docs/setup.md:1: " + HOMEP, add("docs/setup.md", "cd %s/Hermes\n" % HOMEP))
case("home path beside a placeholder on one line", "a personal home path",
     add("docs/setup.md", "cp /Users/YOU/x %s/x\n" % HOMEP))
case("home path in UTF-16", "a personal home path",
     lambda w, o, p: (open(os.path.join(w, "docs/u.txt"), "wb").write((HOMEP + "/x").encode("utf-16")),
                      git(w, "add", "docs/u.txt")))
A2 = ADDR.encode()
case("an address in UTF-16", "an e-mail address", add_raw("docs/u.txt", ("ask %s\n" % ADDR).encode("utf-16")))
case("an address in a text file with one NUL byte", "docs/f.json:2: " + ADDR,
     add_raw("docs/f.json", b'{"raw": "\0",\n "mail": "' + A2 + b'"}\n'))
case("a NUL byte beside the @", "docs/f.json: " + ADDR, add_raw("docs/f.json", b"to " + A2.replace(b"@", b"\0@") + b"\n"))
case("an address in a picture's text field", "docs/p.png", add_raw(
    "docs/p.png", b"\x89PNG\r\n\x1a\n" + bytes(range(256)) * 4 + b"tEXtAuthor\0Some Body <" + A2 + b">" + bytes(range(256))))
case("an address git makes up from this Mac's name", "somebody" + "@Somebodys-Mac.local",
     add("docs/s.md", "ssh somebody" + "@Somebodys-Mac.local\n"))
case("an address inside a company", "an e-mail address", add("docs/s.md", "somebody" + "@build.corp.internal\n"))
case("home path in the message", "the commit message", title="1.0.1: from %s/Desktop" % HOMEP)
case("never-publish path", "a never-publish path", add("data/state.db", "binary-ish\n"))
case("an address in a file", "docs/who.md:2: " + ADDR, add("docs/who.md", "ask\n%s\n" % ADDR))
case("an address in the message", "an e-mail address", title="1.0.1: thanks %s" % ADDR)
case("unit tier fails", "preflight failed on the public tree", add("unit-tier-fails", "x\n"))
case("inline script does not parse", "inline <script>",
     add("dashboard/index.html", "<!doctype html>\n<script>\nvar a = ;\n</script>\n"))
case("VERSION mismatch", "not 1.0.2", version="1.0.2")
for n, (v, why) in enumerate((("1.0.1-a..b", "is not a semver"), ("1.0.1-.", "is not a semver"),
                             ("1.0.1-", "is not a semver"), ("1.0.1-a.", "is not a semver"),
                             ("1.0.1-x.lock", "git cannot make a tag"), ("1.0.1\n1.0.2", "git cannot make a tag"))):
    case("bad version %d, %r" % (n, v), why, version=v, stage=v)
case("no CHANGELOG section", "CHANGELOG.md has no", add("CHANGELOG.md", "# Changelog\n\nsee ## [1.0.1]\n"))
out = case("no terminal and no RELEASE_CONFIRM", "RELEASE_CONFIRM=1.0.1:", confirm=False)
check("...after showing what would be published", "| 1.0.1: test release" in out, out)
case("a confirmation of another tree", "is not 1.0.1:", confirm="1.0.1:000000000000",
     extra={"RELEASE_CONFIRM": "1.0.1:000000000000"})
case("an ordinary public address", "users.noreply.github.com", opts=["--email", ADDR], gone=[ADDR])
case("a noreply look-alike", "users.noreply.github.com",
     opts=["--email", "octo@users.noreply.github.com.example.com"])
case("no public address set", "git config release.publicEmail",
     lambda w, o, p: git(w, "config", "release.publicEmail", ""))
case("both remotes are one", "origin and public are the same repository",
     lambda w, o, p: git(w, "remote", "set-url", "--push", "origin", p))

print("\n   the list of what is left out")
case("a listed path that is not there", "\"docs/GONE.md\" is not in the release",
     add("tools/public-exclude.txt", ".claude/\ndocs/NEEDS-YOU.md\ndocs/GONE.md\n"))
case("a folder written as a file", "write it with a / at the end", add("tools/public-exclude.txt", ".claude\n"))
case("a pattern in the list", "is not a plain path", add("tools/public-exclude.txt", "docs/*\n"))
case("no list at all", "public-exclude.txt is not in the release",
     lambda w, o, p: git(w, "rm", "-q", "tools/public-exclude.txt"))
case("a file left out before is no longer", ADDR, add("tools/public-exclude.txt", ".claude/\n"))

print("\n   addresses that may be there")
work, origin, public = make_repo("allowed")
stage_release(work)
add_raw("docs/ok.png", b"\x89PNG\r\n\x1a\n" + bytes(range(256)) * 4 + b"icon@2x.png\0next\0Author\0noreply@github.com\0"
        + b"\xffx" + b"@q.zz\0")(work, origin, public)           # the last one is six bytes of data, no address
add("docs/ok.md", "%s, a@b.example.com, git" % NOREPLY + "@github.com, user@proxy.local\n")(work, origin, public)
rc, out = run_release(work, opts=["--dry-run"])
check("a file name, a noreply address beside a NUL byte, chance bytes and examples are no hit", rc == 0, out)

print("\n   private words")
WORDS = os.path.join(TMP, "words.txt")
with open(WORDS, "w") as f:
    f.write("# names\n\nZanzibar Holdings\nLiz\n")
out = case("a private word in a file", "docs/w.md:3: the word on line 3 of your list",
           add("docs/w.md", "one\ntwo\nfor zanzibar\nHOLDINGS\n"), words=WORDS, gone=["zanzibar"])
case("a private word in a file name", "the file with id", add("docs/liz-list.md", "x\n"), words=WORDS, gone=["liz"])
case("a private word in the message", "the commit message", title="1.0.1: for LIZ", words=WORDS, gone=["liz"])
case("a private word beside an address", "not shown", add("docs/w.md", "liz.%s\n" % ADDR), words=WORDS, gone=["liz"])
case("a list that is not there", "names a file that is not there", words=os.path.join(TMP, "no-such-list"))


def inside(work, origin, public):
    write(work, "words.txt", "Liz\n")


work, origin, public = make_repo("inside")
stage_release(work)
inside(work, origin, public)
before = snapshot(work, origin, public)
rc, out = run_release(work, words=os.path.join(work, "words.txt"))
refused("a list inside the repository", work, origin, public, before, rc, out, "inside the repository")
rc, out = run_release(work)
check("without a list it says that names are not checked", rc == 0 and "no list of private words" in out, out)
work, origin, public = make_repo("words-ok")
stage_release(work)
write(HOME, ".config/hermes-release/private-words.txt", "Liz\nnot in there\n")
write(work, "docs/w.md", "we realize that\n")          # a short word counts only whole
git(work, "add", "docs/w.md")
rc, out = run_release(work)
check("the list in ~/.config is found, and a short word inside another is no hit",
      rc == 0 and "2 private words" in out and "not in there" not in out, out)
os.remove(os.path.join(HOME, ".config/hermes-release/private-words.txt"))

print("\n   a remote that moved")
other = os.path.join(TMP, "other")
work, origin, public = make_repo("diverged")
subprocess.run(["git", "clone", "-q", public, other], env=ENV, check=True)
write(other, "README", "someone else\n")
git(other, "add", "README")
git(other, "commit", "-q", "-m", "a commit only public has")
git(other, "push", "-q", "origin", "main")
stage_release(work)
before = snapshot(work, origin, public)
rc, out = run_release(work)
refused("public has a commit of its own", work, origin, public, before, rc, out, "is not a release this checkout knows")
rc, out = run_release(work, opts=["--public-head", before["public"]])
check("--public-head with its id goes on top of it",
      rc == 0 and git(public, "rev-parse", "main^") == before["public"], out)


def origin_moves(work, origin, public):
    t = git(work, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "from another Mac")
    git(work, "push", "-q", "origin", t + ":refs/heads/main")


case("origin has a commit this checkout lacks", "origin/main is not an ancestor", origin_moves)

work, origin, public = make_repo("rejected")
stage_release(work)
write(public, "hooks/pre-receive", "#!/bin/sh\nexit 1\n", 0o755)
was = git(public, "rev-parse", "main")
rc, out = run_release(work)
m = re.search(r"git push public ([0-9a-f]{40}):refs/heads/main", out)
check("public refuses the push: said, with the one command that finishes it",
      rc != 0 and m is not None and git(public, "rev-parse", "main") == was
      and git(origin, "rev-parse", "main") == git(work, "rev-parse", "HEAD"), out)
ci("completed success\n")
rc, out = run_script(work, ["--tag", "1.0.1"])
check("--tag refuses while public does not have it", rc != 0 and "public/main is not" in out
      and "v1.0.1" not in git(origin, "tag"), out)
write(work, "docs/guide.md", "without the bad part\n")
git(work, "add", "docs/guide.md")
os.remove(os.path.join(public, "hooks", "pre-receive"))
rc, out = run_release(work, title="1.0.1: again")
check("or the fix is staged and the same version released again",
      rc == 0 and git(public, "rev-parse", "main^") == was
      and git(public, "show", "main:docs/guide.md") == "without the bad part", out)

work, origin, public = make_repo("again")
stage_release(work)
elsewhere = os.path.join(TMP, "elsewhere")
subprocess.run(["git", "clone", "-q", public, elsewhere], env=ENV, check=True)
write(elsewhere, "README", "someone else\n")
git(elsewhere, "add", "README")
git(elsewhere, "commit", "-qm", "somebody else")
git(elsewhere, "push", "-q", "origin", "HEAD:refs/heads/tmp")
git(public, "update-ref", "-d", "refs/heads/tmp")
other_tip = git(elsewhere, "rev-parse", "HEAD")
write(origin, "hooks/post-receive", "#!/bin/sh\nunset GIT_DIR GIT_QUARANTINE_PATH\n"
      "git -C '%s' update-ref refs/heads/main %s\n" % (public, other_tip), 0o755)
rc, out = run_release(work)
os.remove(os.path.join(origin, "hooks", "post-receive"))
head = git(work, "rev-parse", "HEAD")
check("public/main moves between the two pushes: refused, and it says how to go on",
      rc != 0 and git(public, "rev-parse", "main") == other_tip and "public/main moved" in out
      and "again with --public-head <its id>" in out, out)
before = snapshot(work, origin, public)
rc, out = run_release(work)
refused("again with nothing staged, the new commit not looked at", work, origin, public, before, rc, out,
        "is not a release this checkout knows")
rc, out = run_release(work, title="another title", opts=["--public-head", other_tip])
check("again with nothing staged and --public-head: only public gets a commit, on top of that one",
      rc == 0 and git(public, "rev-parse", "main^") == other_tip
      and git(work, "rev-parse", "HEAD") == head == git(origin, "rev-parse", "main"), out)
check("...with the release commit's own message and tree",
      git(public, "log", "-1", "--format=%s|%b", "main") == "1.0.1: test release|The body line."
      and git(public, "show", "main:dashboard/app.py") == "X = 2", out)
check("...and not one private commit", not set(git(work, "rev-list", "HEAD").split())
      & {ln.split()[0] for ln in git(public, "cat-file", "--batch-all-objects", "--batch-check").splitlines()}, out)
before = snapshot(work, origin, public)
rc, out = run_release(work)
refused("once more, when public has it", work, origin, public, before, rc, out, "public already has release 1.0.1")
rc, out = run_script(work, ["--tag", "1.0.1"])
check("--tag then works", rc == 0 and git(origin, "rev-parse", "v1.0.1^{commit}") == head, out)
write(work, "docs/guide.md", "later\n")
git(work, "commit", "-qam", "later")
rc, out = run_script(work, ["1.0.1", "t"])
check("another commit on top is not the release commit: nothing is staged", rc != 0 and "nothing is staged" in out, out)

print("\n   origin moves")


def second_mac(work, origin):
    """a clone whose next commit is ready to be pushed to origin; the command that does it"""
    mac = os.path.join(os.path.dirname(origin), "mac2")
    subprocess.run(["git", "clone", "-q", origin, mac], env=ENV, check=True)
    write(mac, "other.txt", "from the other Mac\n")
    git(mac, "add", "other.txt")
    git(mac, "commit", "-qm", "from the other Mac")
    return "git -C '%s' push -q origin HEAD:main" % mac, git(mac, "rev-parse", "HEAD")


work, origin, public = make_repo("origin-moves")
stage_release(work)
before = snapshot(work, origin, public)
move, tip = second_mac(work, origin)
rc, out = run_release(work, meanwhile=move)
after = snapshot(work, origin, public)
check("origin/main moves while the tests run: nothing is committed or pushed",
      rc != 0 and "origin/main is no longer %s" % before["origin"] in out and after["origin"] == tip
      and all(after[k] == before[k] for k in ("head", "index", "public", "public_tags", "origin_tags")), out)
m = re.search(r"bring it into main \((.*?)\)", out)
p = subprocess.run(["bash", "-ec", m.group(1)], cwd=work, env=ENV, capture_output=True, text=True)
rc, out = run_release(work)
check("...the way it names brings it in and keeps what was staged; then the release goes through",
      p.returncode == 0 and rc == 0 and git(origin, "rev-parse", "main^") == tip
      and git(public, "show", "main:other.txt") == "from the other Mac", p.stderr + out)
for how in ("merge", "rebase"):
    work, origin, public = make_repo("origin-moves-late-" + how)
    stage_release(work)
    move, tip = second_mac(work, origin)
    write(work, ".git/hooks/post-commit", "#!/bin/sh\nunset GIT_DIR GIT_INDEX_FILE\n%s\n" % move, 0o755)
    rc, out = run_release(work)
    os.remove(os.path.join(work, ".git", "hooks", "post-commit"))
    release = git(work, "rev-parse", "HEAD")
    m = re.search(r"When it is fixed: (.*)$", out, re.M)
    check("[%s] origin/main moves after the last look: origin refuses, public gets nothing, and it says not to rebase"
          % how, rc != 0 and "origin push rejected" in out and "do NOT rebase" in out and m
          and git(origin, "rev-parse", "main") == tip and git(public, "rev-list", "--count", "main") == "1", out)
    git(work, "fetch", "-q", "origin")
    git(work, *(["merge", "-q", "--no-edit"] if how == "merge" else ["rebase", "-q"]), "origin/main")
    p = subprocess.run(["bash", "-ec", m.group(1)], cwd=work, env=ENV, capture_output=True, text=True)
    check("[%s] then the command it named finishes both" % how, p.returncode == 0, p.stderr)
    rc, out = run_script(work, ["--tag", "1.0.1"])
    if how == "rebase":
        m = re.search(r"Bring it back with a merge: (.*), then run this again", out)
        check("[rebase] --tag says that the release commit was made anew, and the way back",
              rc != 0 and "in neither origin/main nor your main" in out and m and "v1.0.1" not in git(origin, "tag"), out)
        p = subprocess.run(["bash", "-ec", m.group(1)], cwd=work, env=ENV, capture_output=True, text=True,
                           stdin=subprocess.DEVNULL)
        rc, out = run_script(work, ["--tag", "1.0.1"])
        check("[rebase] ...which works, without a force", p.returncode == 0, p.stderr)
    check("[%s] --tag works: origin's tag is the release commit, public's its own" % how,
          rc == 0 and git(origin, "rev-parse", "v1.0.1^{commit}") == release
          and git(public, "rev-parse", "v1.0.1") == git(public, "rev-parse", "main"), out)

print("\n   the addresses of the two remotes")
REPO_PUB = "example/not-a-repo"
work, origin, public = make_repo("addresses")
before = snapshot(work, origin, public)


def remotes(o=None, p=None, op=None, pp=None):
    """run with these addresses (None: the local ones); nothing is staged, so a
    run that likes them stops at the next check, before any network"""
    for name, url, push, local in (("origin", o, op, origin), ("public", p, pp, public)):
        git(work, "remote", "set-url", name, url or local)
        git(work, "config", "--unset-all", "remote.%s.pushurl" % name, check_rc=False)
        if push:
            git(work, "remote", "set-url", "--push", name, push)
    outs = []
    for args in (["1.0.1", "t"], ["--tag", "1.0.1"], ["--fresh-history", "1.0.1", "t"]):
        rc, out = run_script(work, args)
        outs.append((rc, out))
    for name, local in (("origin", origin), ("public", public)):
        git(work, "remote", "set-url", name, local)
        git(work, "config", "--unset-all", "remote.%s.pushurl" % name, check_rc=False)
    return outs


def no(label, want, **kw):
    got = remotes(**kw)
    check("[%s] refused in all three modes: %s" % (label, want),
          all(rc != 0 and want in out for rc, out in got), got)
    check("[%s] no address is printed" % label, not any("s3cret" in out for _rc, out in got), got)


def yes(label, **kw):
    got = remotes(**kw)
    check("[%s] accepted" % label, "nothing is staged" in got[0][1] and "nothing is staged" in got[2][1]
          and "has not made release" in got[1][1], got)


PRIVATE = "https://github.com/Example/private.git"
FORMS = ("https://github.com/example/not-a-repo.git", "https://github.com/Example/Not-A-Repo",
         "https://github.com/example/not-a-repo/", "https://octo:s3cret@github.com/example/not-a-repo.git",
         "git@github.com:example/not-a-repo.git", "github.com:/EXAMPLE/not-a-repo",
         "ssh://git@github.com/example/not-a-repo.git", "ssh://git" + "@ssh.github.com:443/example/not-a-repo")
for form in FORMS:
    shown = form.replace("octo:s3cret", "login")
    no("origin is %s" % shown, "origin is the public repository", o=form, p=FORMS[0])
    no("origin only pushes to %s" % shown, "origin is the public repository", o=PRIVATE, op=form, p=FORMS[0])
    yes("public is %s" % shown, o=PRIVATE, p=form)
no("origin by a name of ssh's own", "origin is the public repository", o="work:example/not-a-repo.git", p=FORMS[0])
no("public is another repository", "public is not example/not-a-repo", o=PRIVATE,
   p="https://github.com/example/something-else.git")
no("public pushes to another repository", "public is not example/not-a-repo", o=PRIVATE, p=FORMS[0],
   pp="git@github.com:example/not-a-repo2.git")
no("both are the private one, once as ssh and once as https", "origin and public are the same repository",
   o=PRIVATE, p="git@github.com:example/Private.git")
no("public reads from a folder and pushes to GitHub", "a folder on this Mac and GitHub", pp=FORMS[0])
no("public reads from GitHub and pushes to a folder", "a folder on this Mac and GitHub", p=FORMS[0], pp=public)
yes("public reads and pushes at GitHub, written in two ways", o=PRIVATE, p=FORMS[0], pp=FORMS[4])
no("the right name on another host", "public is not at github.com", o=PRIVATE,
   p="https://s3cret@github.com.example.org/example/not-a-repo.git")
no("an address that hides its name", "cannot tell which repository", o="https://github.com/example/not%2Da-repo", p=FORMS[0])
no("a path that climbs", "cannot tell which repository", o="https://github.com/x/../example/not-a-repo", p=FORMS[0])
no("the same folder, written another way", "origin and public are the same repository",
   p=os.path.join(public, "..", "origin.git"))
no("the same folder as file://", "origin and public are the same repository", p="file://" + origin)
check("nothing changed anywhere", snapshot(work, origin, public) == before)
stage_release(work)
before = snapshot(work, origin, public)
rc, out = run_release(work, meanwhile="git -C '%s' remote set-url --push public '%s'" % (work, origin))
refused("public's push address changes while the tests run", work, origin, public, before, rc, out,
        "origin and public are the same repository")
git(work, "config", "--unset", "remote.public.pushurl")
rc, out = run_release(work, meanwhile="git -C '%s' update-ref refs/heads/main $(git -C '%s' commit-tree -m x %s)"
                      % (public, public, git(public, "rev-parse", "main^{tree}")))
moved = git(public, "rev-parse", "main")
check("public/main moves while the tests run: nothing is committed or pushed",
      rc != 0 and "is no longer %s" % before["public"] in out and moved != before["public"]
      and git(origin, "rev-parse", "main") == before["origin"] and git(work, "rev-parse", "HEAD") == before["head"], out)

git(public, "update-ref", "refs/heads/main", before["public"])
rc, out = run_release(work, meanwhile="mv '%s' '%s.away'" % (origin, origin))
os.rename(origin + ".away", origin)
refused("origin cannot be reached any more when the tests are done", work, origin, public, before, rc, out,
        "cannot reach origin to look at main again")

print("\n   binary files are named before the question")
work, origin, public = make_repo("binary")
PNG = b"\x89PNG\r\n\x1a\n\0\0"


def raw(root, rel, data):
    with open(_mk(root, rel), "wb") as f:
        f.write(data)


for rel, data in (("docs/old.png", PNG + b"1"), ("docs/same.png", PNG + b"2")):
    raw(work, rel, data)
stage_release(work)
git(work, "add", "docs")
rc, out = run_release(work)
check("the release with two pictures goes out", rc == 0 and "new     docs/old.png (11 bytes)" in out, out)
raw(work, "docs/old.png", PNG + b"333")
raw(work, "docs/no-nul.gif", b"GIF89a")
raw(work, "docs/latin.dat", b"caf\xe9\n")
git(work, "add", "docs")
stage_release(work, "1.0.2")
rc, out = run_release(work, "1.0.2", confirm=False)
part = out[out.find("LOOK AT THESE YOURSELF"):out.find("RELEASE_CONFIRM=")]
check("a changed one, and new ones without a NUL byte, are listed with their size",
      all(x in part for x in ("changed docs/old.png (13 bytes)", "new     docs/no-nul.gif (6 bytes)",
                              "new     docs/latin.dat (5 bytes)")), out)
check("an unchanged one is only counted, a text file is not named",
      "docs/same.png" not in part and "1 other binary file(s)" in part and "VERSION" not in part, out)

print("\n   --fresh-history")
work, origin, public = make_repo("fresh")
stage_release(work)
rc, out = run_release(work)
old = git(public, "rev-parse", "main")
check("(a public main with two commits)", rc == 0 and git(public, "rev-list", "--count", "main") == "2", out)
tree1 = git(public, "rev-parse", "main^{tree}")
git(public, "update-ref", "refs/heads/old-branch", "v1.0.0")
git(public, "update-ref", "refs/pull/7/head", git(public, "commit-tree", tree1, "-p", "v1.0.0", "-m", "a pull request"))
git(public, "update-ref", "refs/pull/7/merge", git(public, "commit-tree", tree1, "-p", old, "-p", "refs/pull/7/head", "-m", "m"))
git(public, "tag", "-a", "noted", "-m", "x", "v1.0.0")
with open(RELEASES, "w") as f:
    f.write("v1.0.0\nv0.9-draft\n")
stage_release(work, "2.0.0")
before = snapshot(work, origin, public)
refs = git(public, "for-each-ref")
rc, out = run_script(work, ["--tag", "--fresh-history", "2.0.0"])
refused("--tag with --fresh-history", work, origin, public, before, rc, out, "usage:")
rc, out = run_release(work, "2.0.0", opts=["--fresh-history", "--dry-run"])
check("a dry run goes through, and says it would replace main",
      rc == 0 and "would be REPLACED by ONE commit without a parent" in out
      and "it is now %s, 2 commit(s)" % old in out and "scan ok" in out and "preflight ok" in out, out)
LEFT = ("branch        old-branch  %s" % git(public, "rev-parse", "v1.0.0"),
        "tag           v1.0.0  %s" % git(public, "rev-parse", "v1.0.0"),
        "tag           noted  ", "pull request  #7\n", "release       v1.0.0\n",
        "release       v0.9-draft  (public has no such tag: a draft?)")
check("...and names what would still hold the old history, main not among it",
      all(x in out for x in LEFT) and out.count("#7") == 1 and "branch        main" not in out, out)
check("...and changes nothing, here or there",
      snapshot(work, origin, public) == before and git(public, "for-each-ref") == refs
      and not git(work, "for-each-ref", "refs/hermes-release-seen"), out)
m = re.search(r"RELEASE_CONFIRM=(\S+)$", out, re.M)
check("its token is one of its own, with the old head in it",
      m and re.match(r"fresh-history:2\.0\.0:[0-9a-f]{12}:%s$" % old[:12], m.group(1)), out)
rc, out = run_script(work, ["2.0.0", "2.0.0: test release"], confirm=m.group(1))
refused("its confirmation in a normal release", work, origin, public, before, rc, out, "RELEASE_CONFIRM is not 2.0.0:")
rc, out = run_script(work, ["--fresh-history", "2.0.0", "2.0.0: test release"],
                     confirm=m.group(1).split(":", 1)[1].rsplit(":", 1)[0])
refused("a normal confirmation in this one", work, origin, public, before, rc, out, "RELEASE_CONFIRM is not fresh-history:")
add("docs/setup.md", "cd %s/Hermes\n" % HOMEP)(work, origin, public)
before2 = snapshot(work, origin, public)
rc, out = run_release(work, "2.0.0", opts=["--fresh-history"])
refused("the scan holds here too", work, origin, public, before2, rc, out, "a personal home path")
git(work, "rm", "-qf", "docs/setup.md")
rc, out = run_release(work, "2.0.0", opts=["--fresh-history", "--email", ADDR])
refused("an ordinary address here too", work, origin, public, before, rc, out, "users.noreply.github.com")
write(work, "unit-tier-fails", "x\n")
git(work, "add", "unit-tier-fails")
before2 = snapshot(work, origin, public)
rc, out = run_release(work, "2.0.0", opts=["--fresh-history"])
refused("the unit tier here too", work, origin, public, before2, rc, out, "preflight failed on the public tree")
git(work, "rm", "-qf", "unit-tier-fails")

# the lease: public/main moves after the last look, between origin's push and public's
other_tip = git(public, "commit-tree", tree1, "-p", old, "-m", "somebody else")
write(origin, "hooks/post-receive", "#!/bin/sh\nunset GIT_DIR GIT_QUARANTINE_PATH\n"
      "git -C '%s' update-ref refs/heads/main %s\n" % (public, other_tip), 0o755)
rc, out = run_release(work, "2.0.0", opts=["--fresh-history"])
os.remove(os.path.join(origin, "hooks", "post-receive"))
check("a wrong lease: the forced push is refused and somebody else's commit stays",
      rc != 0 and "PUBLIC push rejected" in out and git(public, "rev-parse", "main") == other_tip, out)
check("...and origin has the release, as a plain fast-forward",
      git(origin, "rev-parse", "main") == git(work, "rev-parse", "HEAD")
      and git(origin, "rev-parse", "main^") == before["origin"], out)
m = re.search(r"git push --force-with-lease=refs/heads/main:(\S+) public ([0-9a-f]{40}):refs/heads/main", out)
check("...and the one command that finishes it keeps the exact lease", m and m.group(1) == old, out)
p = subprocess.run(["git", "-C", work] + m.group(0).split()[1:], env=ENV, capture_output=True, text=True)
check("...so by hand it is refused as well while the other commit is there",
      p.returncode != 0 and git(public, "rev-parse", "main") == other_tip, p.stderr)
ci("completed success\n")
rc, out = run_script(work, ["--tag", "2.0.0"])
check("--tag refuses until then, and says the same command",
      rc != 0 and m.group(0) in out and "v2.0.0" not in git(origin, "tag"), out)

before2 = snapshot(work, origin, public)
rc, out = run_release(work, "2.0.0", opts=["--fresh-history", "--dry-run", "--public-head", other_tip])
check("...and again with nothing staged, it would replace that commit once it was looked at",
      rc == 0 and "it is now %s, 3 commit(s)" % other_tip in out and "nothing is staged and HEAD is" in out
      and snapshot(work, origin, public) == before2, out)

git(public, "update-ref", "refs/heads/main", old)
write(work, "docs/guide.md", "once more\n")
git(work, "add", "docs/guide.md")
origin_was = git(origin, "rev-parse", "main")
git(origin, "config", "receive.denyNonFastForwards", "true")
rc, out = run_release(work, "2.0.0", title="2.0.0: a fresh start", opts=["--fresh-history"])
new = git(public, "rev-parse", "main")
check("it goes through: public main is one commit without a parent",
      rc == 0 and git(public, "rev-list", "--parents", "main") == new and new != old, out)
check("its tree is the release's without the list",
      git(public, "show", "main:docs/guide.md") == "once more"
      and "docs/NEEDS-YOU.md" not in git(public, "ls-tree", "-r", "--name-only", "main"), out)
check("its author and committer are the noreply address, its message the release's",
      git(public, "log", "-1", "--format=%an %ae %cn %ce|%s|%b", "main")
      == "Octo %s Octo %s|2.0.0: a fresh start|The body line." % (NOREPLY, NOREPLY), out)
check("origin keeps its whole history", git(origin, "rev-parse", "main^") == origin_was
      and git(origin, "rev-parse", "main") == git(work, "rev-parse", "HEAD"), out)
check("no other ref of public was touched",
      [ln for ln in git(public, "for-each-ref").splitlines() if not ln.endswith("refs/heads/main")]
      == [ln for ln in refs.splitlines() if not ln.endswith("refs/heads/main")], out)
end = out[out.find("STILL HOLDING THE OLD HISTORY"):out.find("Forks keep it too")]
check("the list is said again at the end, after the push", all(x in end for x in LEFT) and new not in end, out)
check("it says what this means for a git clone on the main channel",
      "git clone on the main channel" in out[:out.find("static checks ok")] + out[out.find("Forks keep it too"):]
      and out.count("--channel stable") == 2, out)
check("nothing it looked at is kept here", not git(work, "for-each-ref", "refs/hermes-release-seen"), out)
rc, out = run_script(work, ["--tag", "2.0.0"])
check("--tag works on it", rc == 0 and git(public, "rev-parse", "v2.0.0") == new, out)
stage_release(work, "2.0.1")
rc, out = run_release(work, "2.0.1")
check("the next normal release goes on top of the new root, without a force",
      rc == 0 and git(public, "rev-list", "--parents", "main").splitlines()[-1] == new
      and git(public, "rev-parse", "main^") == new and "FRESH" not in out, out)
os.remove(RELEASES)
git(public, "update-ref", "-d", "refs/pull/7/merge")
stage_release(work, "2.0.2")
rc, out = run_release(work, "2.0.2", opts=["--fresh-history", "--dry-run"])
check("GitHub does not say its releases: it says where to look", rc == 0 and "could not ask GitHub" in out
      and "branch        old-branch" in out, out)
open(RELEASES, "w").close()

print("\n   the question at a terminal")


def at_terminal(work, answer, opts=()):
    pid, fd = pty.fork()
    if pid == 0:
        try:
            os.chdir(work)
            os.dup2(os.open(os.devnull, os.O_RDONLY), 0)       # no body
            os.execvpe("bash", ["bash", "tools/release.sh"] + list(opts) + ["1.0.1", "1.0.1: typed"], ENV)
        finally:
            os._exit(127)
    out, asked = b"", False
    while True:
        try:
            got = os.read(fd, 65536)
        except OSError:
            break
        if not got:
            break
        out += got
        if not asked and re.search(rb"Type (the version|\"replace)[^\n]*: ", out):
            asked = True
            os.write(fd, answer.encode() + b"\n")
    os.close(fd)
    return os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]), out.decode("utf-8", "replace"), asked


work, origin, public = make_repo("typed")
stage_release(work)
before = snapshot(work, origin, public)
rc, out, asked = at_terminal(work, "yes")
refused("anything but the version is typed", work, origin, public, before, rc, out, "not confirmed")
rc, out, asked = at_terminal(work, "1.0.1", ["--fresh-history"])
refused("--fresh-history, only the version is typed", work, origin, public, before, rc, out, "not confirmed")
rc, out, asked = at_terminal(work, "1.0.1")
check("typing the version publishes", asked and rc == 0
      and git(public, "log", "-1", "--format=%s", "main") == "1.0.1: typed", out)
work, origin, public = make_repo("typed-fresh")
stage_release(work)
rc, out, asked = at_terminal(work, "replace the public history with 1.0.1", ["--fresh-history"])
check("--fresh-history: its own sentence, typed, does it", asked and rc == 0
      and git(public, "rev-list", "--count", "main") == "1"
      and git(public, "log", "-1", "--format=%s", "main") == "1.0.1: typed", out)

print("\n4. the scan and the gates, on this repository")
with open(SCRIPT) as f:
    rel = f.read()

# The script's own scan over this repository's tracked and new files: a line it
# refuses is found here, and not on the day of a release. The files go into a
# store of their own; nothing is written into this repository.
store = os.path.join(TMP, "scan.git")
subprocess.run(["git", "init", "-q", "--bare", store], env=ENV, check=True)


def store_git(*args, stdin=None):
    p = subprocess.run(["git", "--git-dir=" + store, "--work-tree=" + REPO] + list(args), env=ENV, cwd=REPO,
                       input=stdin, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=300)
    if p.returncode:
        raise RuntimeError(p.stderr.decode("utf-8", "replace"))
    return p.stdout


def own_scan(tree_id):
    commit = store_git("commit-tree", "-m", "a scan", tree_id).decode().strip()
    listing = os.path.join(TMP, "scan.binary")
    src = re.search(r"^HOME_RE=.*?^NOREPLY_RE=[^\n]*\n", rel, re.M | re.S).group(0) \
        + re.search(r"^scan\(\) \{.*?^PY\n\}\n", rel, re.M | re.S).group(0) + 'scan "$@"\n'
    p = subprocess.run(["bash", "-c", src, "scan", commit, "", commit, listing], env=dict(ENV, GIT_DIR=store),
                       capture_output=True, text=True, timeout=300)
    return p.returncode, p.stdout + p.stderr


left_out = []
if os.path.exists(LIST):
    with open(LIST) as f:
        left_out = [ln.strip() for ln in f if ln.strip() and not ln.startswith("#")]
p = subprocess.run(["git", "-C", REPO, "ls-files", "-z", "-co", "--exclude-standard"], env=ENV, stdout=subprocess.PIPE)
if p.returncode == 0:
    names = [n for n in dict.fromkeys(p.stdout.split(b"\0")) if n and os.path.lexists(os.path.join(os.fsencode(REPO), n))]
else:                                          # a release archive has no .git
    names = [n.encode() for n in os.listdir(REPO) if n != ".git"]
store_git("add", "-f", "--pathspec-from-file=-", "--pathspec-file-nul",
          stdin=b"\0".join(b":(literal)" + n for n in names))
if left_out:
    store_git("rm", "-rq", "--cached", "--ignore-unmatch", "--", *[":(literal)" + n.rstrip("/") for n in left_out])
rc, out = own_scan(store_git("write-tree").decode().strip())
print("  " + out.strip().splitlines()[-1] if out.strip() else "  (it said nothing)")
check("the script's own scan passes over this repository's tracked and new files", rc == 0 and "scan ok" in out, out)
blob = store_git("hash-object", "-w", "--stdin", stdin=("ask %s\n" % ADDR).encode()).decode().strip()
store_git("update-index", "--add", "--cacheinfo", "100644,%s,docs/planted.md" % blob)
rc, out = own_scan(store_git("write-tree").decode().strip())
check("...and does stop at an address planted among them", rc != 0 and "docs/planted.md:1: " + ADDR in out, out)
with open(CI_YML) as f:
    ci = f.read()
m_ci = re.search(r"git grep -InE '([^']+)'.*?grep -vE '([^']+)'", ci, re.S)
m_re = re.search(r"^HOME_RE='([^']+)'", rel, re.M)
m_ok = re.search(r"^HOME_OK='([^']+)'", rel, re.M)
check("release.sh's home-path regex is CI's",
      m_ci and m_re and m_ci.group(1) == m_re.group(1), (m_ci and m_ci.groups(), m_re and m_re.group(1)))
check("release.sh's placeholder exclusion is CI's",
      m_ci and m_ok and m_ci.group(2) == m_ok.group(1), (m_ci and m_ci.groups(), m_ok and m_ok.group(1)))
code = "\n".join(ln for ln in rel.splitlines() if not ln.lstrip().startswith("#"))
check("release.sh never stages for you (no git add -A/--all/-u/.)",
      not re.search(r"git add (-A|--all|-u|--update|\.)(\s|$)", code), code[:0])
says = re.sub(r'(echo|die) "(?:[^"\\]|\\.)*"', "", code)       # what it prints is not what it runs
pushes = [ln for ln in says.splitlines() if re.search(r"(^|[ (])push ", ln) and "get-url" not in ln]
check("release.sh never forces a push and never pushes all tags",
      len(pushes) >= 8 and not re.search(r"push [^|]*?(--force|--tags|--mirror|--all|\s-f\b|\s\"?\+)",
                                         "\n".join(pushes)), pushes)
forces = [ln.strip() for ln in says.splitlines() if "--force" in ln and "worktree remove --force" not in ln
          and "update-index -z --force-remove" not in ln]
check("...but for one exact lease on public's main, set only under --fresh-history",
      len(forces) == 1 and forces[0].startswith('LEASE=("--force-with-lease=refs/heads/main:$PUBLIC_WAS")')
      and re.search(r"if \[ \$FRESH = 1 \]; then\n  PARENTS=\(\)\n  LEASE=\(\"--force", code), forces)
leased = [ln for ln in code.splitlines() if "LEASE[@]" in ln]
check("...and used only in the two pushes to public's main",
      len(leased) == 2 and all(re.search(r' public "\$PUB:refs/heads/main"', ln) for ln in leased), leased)
if os.path.exists(LIST):
    with open(LIST) as f:
        listed = [ln.strip() for ln in f if ln.strip() and not ln.startswith("#")]
    check("the repository's own list has the owner's files",
          {".claude/", "docs/NEEDS-YOU.md", "docs/state-snapshot.json"} <= set(listed), listed)
    # all of them here (the private checkout) or none (a public one): a renamed
    # file would otherwise be published by the next release
    # (tracked files: anybody may have a .claude folder of their own)
    there = [p for p in listed if git(REPO, "ls-files", "--", ":(literal)" + p.rstrip("/"), check_rc=False)]
    check("each of them is tracked here, or none is", there in ([], listed), (there, listed))
check("ci.yml can be called as a workflow (workflow_call)",
      re.search(r"^on:\n(?:  .*\n|\s*#.*\n)*?  workflow_call:", ci, re.M) is not None)

with open(REL_YML) as f:
    ry = f.read()


def job_block(text, job):
    m = re.search(r"^  %s:\n((?:    .*\n|\s*\n|\s*#.*\n)*)" % re.escape(job), text, re.M)
    return m.group(1) if m else ""


ci_job = job_block(ry, "ci")
rel_job = job_block(ry, "release")
check("release.yml runs ci.yml as a job",
      re.search(r"^    uses: \./\.github/workflows/ci\.yml\s*$", ci_job, re.M) is not None, ci_job)
check("the release job needs it",
      re.search(r"^    needs: \[?\s*ci\s*\]?\s*$", rel_job, re.M) is not None, rel_job[:400])
check("only the release job can write contents",
      re.search(r"^permissions:\n  contents: read", ry, re.M) is not None
      and "contents: write" in rel_job)
bad = []
in_run, run_indent = False, 0
for ln in ry.splitlines():
    stripped = ln.lstrip()
    ind = len(ln) - len(stripped)
    if in_run and stripped and ind <= run_indent:
        in_run = False
    if re.match(r"(- )?run: \|", stripped):
        in_run, run_indent = True, ind
        continue
    if in_run and "${{" in ln:
        bad.append(ln.strip())
check("no ${{ }} interpolation inside a run: script (env only)", not bad, bad)

shutil.rmtree(TMP, ignore_errors=True)
print("\nTESTS %d passed %d failed" % (PASSES[0], len(FAILS)))
sys.exit(1 if FAILS else 0)
