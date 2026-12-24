#!/usr/bin/env python3
"""hermes_version.py - the one place that knows which Hermes Agent this release
works with, and that judges the one on this Mac.

    python3 dashboard/hermes_version.py check           # run `hermes --version`
    python3 dashboard/hermes_version.py check --quick   # read files, run it only
                                                        # when they do not say
    python3 dashboard/hermes_version.py steps [--back]  # how to get SUPPORTED
    python3 dashboard/hermes_version.py config          # is the agent's config.yaml
                                                        # set to the model on this Mac
    python3 dashboard/hermes_version.py model           # the model that is served here
    python3 dashboard/hermes_version.py set-model       # the command that gives it to the agent

`check` prints one sentence and exits 0 supported, 3 another version, 4 could
not tell, 5 not installed (anything else: this file itself failed); `config`
exits 0 yes, 3 it uses another server, 4 could not tell, 5 no such file, 6 this
Mac's server but not the model it serves. install.sh,
update.sh and install-services.sh ask it that way; update.sh also asks the copy
inside the release it is about to install, because that is the release that has
to work with the Hermes on this Mac. The dashboard (hermes_rpc.py, server.py)
and doctor.py import it.

Two kinds of evidence:
  * what `hermes --version` prints ("Hermes Agent v0.18.0 (2026.7.1) ...");
  * the files of the installed tree (`hermes_cli/__init__.py`). A chat turn
    uses only these: no program is run, and nothing is read again until one of
    the files changes. They are only believed when it is plain which files the
    command runs; anything else is "could not tell", and then the scripts ask
    the command.
"Another version" wins over everything else. The number alone is not trusted:
1.1.0's own pyproject.toml says 1.0.6, so a file only the newer tree has counts
too.

Python 3.9 has to run this: the scripts call it before they have chosen one.
"""
import glob
import json
import os
import re
import shlex
import shutil
import subprocess
import sys

SUPPORTED = "0.18"              # any 0.18.x
OK, OTHER, UNKNOWN, MISSING = "ok", "other", "unknown", "missing"
EXIT = {OK: 0, OTHER: 3, UNKNOWN: 4, MISSING: 5}
MODEL_URL = "http://127.0.0.1:8080/v1"      # model.base_url in this folder's config.yaml
DEFAULT_MODEL = "mlx-community/Qwen3.8-27B-4bit"    # mlx-server.sh's, and its model.default
CONFIG_EXIT = {True: 0, False: 3, None: 4, "file": 5, "model": 6}

# How to get 0.18. The tag's own installer, pinned by its checksum: the one on
# hermes-agent.nousresearch.com installs the newest version and cannot place an
# older one. The tag says 2026.7.1; the version inside it is 0.18.0.
_TAG = "v2026.7.1"
_COMMIT = "19d4174454624a1ca91bc47b8f2a7ae8c3b4b5d3"
_SHA256 = "a93c65b01ea392e179cf872e182bd01a2b65c0c15f17833e9f9569033ef10e07"
_FILE = "hermes-0.18-install.sh"
COMMANDS = (
    "curl -fsSL -o %s https://raw.githubusercontent.com/NousResearch/hermes-agent/%s/scripts/install.sh"
    % (_FILE, _TAG),
    'echo "%s  %s" | shasum -a 256 -c' % (_SHA256, _FILE),
    "bash %s --branch %s --commit %s --skip-setup" % (_FILE, _TAG, _COMMIT),
    "~/.local/bin/hermes --version",
)

_LINE = re.compile(r"(?im)^\s*hermes(?:[ -]agent)?,?\s+(?:version\s+)?v?(\d+(?:\.\d+)+)")
_ASSIGNED = re.compile(r"(?m)^__version__\s*=\s*['\"]([^'\"]+)['\"]")
# a line of a small shell script that does not change what its `exec` starts
_QUIET = re.compile(r"""(?:\#.*|(?:unset|set)\s[\w\s+-]*|(?:export\s+)?(?!PYTHON|HOME=)[A-Za-z_]\w*="""
                    r"""(?:"[^"`$\\]*"|'[^']*'|[^\s"'`$\\;&|()<>]*))?\s*\Z""")
_EXEC = re.compile(r"""exec\s+(?:"(/[^"`$\\]+)"|'(/[^']+)'|(/[^\s"'`$\\;&|()<>*?]+))(\s.*)?\Z""")
_SAME_ARGS = ("", '"$@"', "$@", '${1+"$@"}')
# pip's first lines when the path of its Python has a space or is long
_LONG = re.compile(r"""#!/bin/sh\n'{3}exec' (?:"(/[^"`$\\]+)"|'(/[^']+)'|(/[^\s"'`$\\]+)) "\$0" "\$@"\n""")
_NAME = re.compile(r"python(\d+\.\d+)\Z")
# only the newer serve has it (hermes_cli/web_server_session_relay.py)
_NEWER_ONLY = os.path.join("hermes_cli", "web_server_session_relay.py")


def _numbers(version):
    return [int(n) for n in re.findall(r"\d+", version.split("-")[0].split("+")[0])]


def supported(version):
    """True for 0.18 and every 0.18.x."""
    return _numbers(version)[:2] == _numbers(SUPPORTED)


def judge(text):
    """What `hermes --version` printed -> (verdict, version)."""
    m = _LINE.search(text or "")
    if not m:
        return UNKNOWN, ""
    return (OK if supported(m.group(1)) else OTHER), m.group(1)


def default_bin():
    """The `hermes` this app talks to, and the only one that is judged:
    com.hermes.serve runs ~/.local/bin/hermes."""
    return os.path.join(os.path.expanduser("~"), ".local", "bin", "hermes")


def _head(path, n=8192):
    try:
        with open(path, "rb") as f:
            return f.read(n).decode("utf-8", "replace")
    except OSError:
        return ""


def _group(m):
    return next(filter(None, m.groups()[:3]), "")


def _starts(script):
    """(program, the words after it) of a shell script that only execs one, or
    None: with an `if`, a variable or another command in the way the files do
    not say what it starts."""
    for line in script.splitlines()[1:]:
        m = _EXEC.match(line.strip())
        if m:
            return _group(m), (m.group(4) or "").strip()
        if not _QUIET.match(line.strip()):
            return None
    return None


def _python_of(script):
    """The Python that runs a script, when its first line names one."""
    m = _LONG.match(script) or re.match(r"#!\s*(/\S+)()()\s*\n", script)
    python = _group(m) if m else ""
    return python if os.path.basename(python).startswith("python") else ""


def _init(folder):
    return os.path.join(folder, "hermes_cli", "__init__.py")


def _holds(site):
    """(folder, files that say so): the `hermes_cli` a folder of packages gives,
    its own or, for an install that points at a checkout, that one."""
    if os.path.isfile(_init(site)):
        return site, []
    for f in sorted(glob.glob(os.path.join(glob.escape(site), "__editable__*hermes*"))):
        text = _head(f, 1 << 20)
        m = re.search(r"""['"]hermes_cli['"]\s*:\s*['"](/[^'"]+)/hermes_cli['"]""", text)
        root = m.group(1) if m else text.strip() if f.endswith(".pth") else ""
        if root[:1] == "/" and os.path.isfile(_init(root)):
            return root, [f]
    return "", []


def _tree(script, python):
    """(folder, files that say so) of the `hermes_cli` that Python imports for the
    script, or ("", ...). A copy that another Python's pip once left must never be
    taken for it, so with more than one candidate the answer is none."""
    own = os.path.dirname(script)               # Python looks beside the script first
    if os.path.isfile(_init(own)):
        return own, []
    env, home = os.path.dirname(os.path.dirname(python)), os.path.expanduser("~")
    if os.path.isfile(os.path.join(env, "pyvenv.cfg")):
        sites = glob.glob(os.path.join(glob.escape(env), "lib", "python*", "site-packages"))
        if len(sites) > 1:
            m = re.search(r"(?m)^version(?:_info)?\s*=\s*(\d+\.\d+)", _head(os.path.join(env, "pyvenv.cfg")))
            sites = [os.path.join(env, "lib", "python" + m.group(1), "site-packages")] if m else []
        root, named = _holds(sites[0]) if sites else ("", [])
        beside = os.path.dirname(env)           # Hermes' own checkout is around its environment
        if (sites and not root and os.path.realpath(beside) != os.path.realpath(home)
                and os.path.isfile(_init(beside))):
            root = beside
        return root, named + [_init(p) for p in sites]
    real = os.path.realpath(python)
    m = _NAME.search(python) or _NAME.search(real)
    if not m:
        return "", []
    lib = os.path.join("lib", "python" + m.group(1), "site-packages")
    sites = [os.path.join(home, "Library", "Python", m.group(1), "lib", "python", "site-packages")
             if "/Python.framework/" in real else os.path.join(home, ".local", lib)]
    sites += [os.path.join(os.path.dirname(os.path.dirname(p)), lib) for p in (python, real)]
    sites = list(dict.fromkeys(map(os.path.realpath, sites)))
    found = [r for r in map(_holds, sites) if r[0]]
    root, named = found[0] if len(found) == 1 else ("", [])
    return root, named + [_init(p) for p in sites]


def _follow(hermes):
    """(verdict, folder with its `hermes_cli`, files read on the way). The verdict
    is MISSING when the command leads to nothing, "" when the folder was found.
    The command is a small script that execs <tree>/venv/bin/hermes, or a link."""
    path, seen = hermes, [hermes]
    for _ in range(8):
        path = os.path.realpath(path)
        if not os.path.exists(path):
            return MISSING, "", seen
        script = _head(path)
        seen.append(path)
        python = _python_of(script)
        if python:
            if not os.path.exists(python):
                return MISSING, "", seen
            if "sys.path" in script or not re.search(r"(?m)^\s*(?:from|import) hermes_cli\b", script):
                return UNKNOWN, "", seen
            root, named = _tree(path, python)
            return ("" if root else UNKNOWN), root, seen + named
        shell = re.match(r"#!\s*(?:/usr/bin/env\s+)?(?:/\S*/)?(?:ba|z|da|)sh\b", script)
        target = _starts(script) if shell else None
        if not target:
            return UNKNOWN, "", seen
        if not os.path.exists(target[0]):
            return MISSING, "", seen
        if target[1] not in _SAME_ARGS:
            # 1.1.0: <tree>/.hermes/bin/hermes execs the Python of its own store
            env = os.path.dirname(os.path.dirname(path))
            root = os.path.dirname(env)
            if (os.path.basename(target[0]).startswith("python") and os.path.basename(env) == ".hermes"
                    and root != os.path.realpath(os.path.expanduser("~"))
                    and os.path.isfile(_init(root))):
                return "", root, seen
            return UNKNOWN, "", seen
        path = target[0]
    return UNKNOWN, "", seen


def _files(tree):
    return [_init(tree),
            os.path.join(tree, "install-stamp.json"), os.path.join(tree, _NEWER_ONLY)]


def _judge_tree(tree):
    init, stamp, newer = _files(tree)
    m = _ASSIGNED.search(_head(init, 65536))
    version = m.group(1) if m else ""
    if not version:                       # 1.x keeps the number in a stamp file
        try:
            got = json.loads(_head(stamp, 65536)).get("baseVersion")
            version = got if isinstance(got, str) and _numbers(got)[:1] else ""
        except (ValueError, AttributeError):
            pass
        if not any(_numbers(version)):    # its "0.0.0" means it does not know
            version = ""
    if os.path.exists(newer):
        return OTHER, "" if version and supported(version) else version
    if len(_numbers(version)) < 2:
        return UNKNOWN, ""
    return (OK if supported(version) else OTHER), version


def _stat(path):
    try:
        st = os.stat(path)
        return (st.st_ino, st.st_size, st.st_mtime_ns)
    except OSError:
        return None


ELSEWHERE = "it is at %s, and this app starts ~/.local/bin/hermes"      # a remark of look()
_memo = {}      # hermes path -> (files looked at, their stats, answer)


def installed(hermes=None):
    """(verdict, version) from the installed files. Runs nothing; when nothing
    changed since the last call it is a handful of os.stat calls."""
    hermes = hermes or default_bin()
    kept = _memo.get(hermes)
    if kept and kept[1] == [_stat(p) for p in kept[0]]:
        return kept[2]
    verdict, tree, way = _follow(hermes)
    if verdict:                           # not kept: the files may still come
        return verdict, ""
    files = way + _files(tree)
    seen = [_stat(p) for p in files]      # before the read, so a change during it counts
    answer = _judge_tree(tree)
    _memo[hermes] = (files, seen, answer)
    return answer


def _ask(hermes):
    """(what `hermes --version` printed, whether it failed)."""
    try:
        p = subprocess.run([hermes, "--version"], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                           stderr=subprocess.STDOUT, timeout=30)
        out, failed = p.stdout, p.returncode != 0
    except subprocess.TimeoutExpired as e:      # it may have said it before it hung
        out, failed = e.stdout, True
    except (OSError, subprocess.SubprocessError):
        out, failed = b"", True
    return (out or b"").decode("utf-8", "replace"), failed


def _elsewhere():
    """(path, verdict, version) of a Hermes Agent that is on PATH while there is
    none where this app starts it, else ("", MISSING, ""). Other programs have
    the same name (a JavaScript engine): its files or its own words must say so."""
    if os.path.lexists(default_bin()):
        return "", MISSING, ""
    for folder in dict.fromkeys(os.environ.get("PATH", "").split(os.pathsep)):
        path = shutil.which("hermes", path=folder) if folder else None
        if not path:
            continue
        path = os.path.abspath(path)
        verdict, version = installed(path)
        if verdict in (OK, OTHER):
            return path, verdict, version
        text = _ask(path)[0] if verdict == UNKNOWN else ""
        if re.search(r"(?i)\bhermes[ -]agent\b", text):
            return (path,) + judge(text)
    return "", MISSING, ""


def look(hermes=None, quick=False):
    """(verdict, version, remark), running `hermes --version`; the remark says why
    it could not tell, or what is wrong all the same. quick: run it only when the
    files do not say."""
    if hermes is None:
        hermes = default_bin()
        other, verdict, version = _elsewhere()
        if verdict == OTHER:
            return verdict, version, ""
        if verdict == OK:
            return MISSING, "", ELSEWHERE % other
    verdict, version = installed(hermes)
    if verdict == MISSING:
        return verdict, "", ("%s is there, but the program it starts is gone" % hermes
                             if os.path.lexists(hermes) else "")
    if verdict == OTHER or (quick and verdict == OK):
        return verdict, version, ""
    text, failed = _ask(hermes)
    printed, number = judge(text)
    if printed == OTHER:
        return OTHER, number, ""
    remark = "`%s --version` did not work" % hermes if failed else ""
    if OK in (printed, verdict):
        return OK, number or version, remark
    return UNKNOWN, "", remark or "`%s --version` printed no version it could read" % hermes


def _named(version):
    return "Hermes Agent %s" % version if version else "a newer Hermes Agent"


def _older(version):
    return bool(version) and _numbers(version)[:2] < _numbers(SUPPORTED)


def sentence(verdict, version="", why=""):
    """One plain sentence for a terminal."""
    if verdict == OK:
        return "Hermes Agent %s%s" % (version, ", but %s." % why if why else "")
    if verdict == MISSING:
        return "Hermes Agent is not %s%s." % (
            "where this app starts it" if why.startswith(ELSEWHERE.split("%s")[0]) else "installed on this Mac",
            ": " + why if why else "")
    if verdict == UNKNOWN:
        return ("Could not tell which Hermes Agent this Mac has: %s. This app was tested with %s."
                % (why or "nothing here names its version", SUPPORTED))
    return "This Mac has %s. This app was tested with %s, and %s." % (
        _named(version), SUPPORTED,
        "older ones were never tried with it" if _older(version) else "on newer ones new chats fail")


def refusal(hermes=None):
    """What a chat turn answers on a Hermes known to be another version, else
    "". Unknown and missing say nothing: the turn goes on as it always did."""
    verdict, version = installed(hermes)
    if verdict != OTHER:
        return ""
    return ("Nothing was run: this Mac has %s, and this app works only with %s. To get %s back, "
            "run ./install.sh in the Hermes Assistant folder in a terminal; it changes nothing "
            "and prints the steps. Do not run hermes update."
            % (_named(version), SUPPORTED, SUPPORTED))


def active_model():
    """The model the server on this Mac serves, and the only one: it refuses a
    request for any other. The dashboard's choice, as mlx-server.sh reads it;
    "" when the file does not hold one plain name."""
    path = os.path.join(os.path.expanduser("~"), ".hermes", "dashboard", "active-model")
    name = _head(path).strip() or DEFAULT_MODEL
    return name if re.match(r"[^\s\x00-\x1f]{1,300}\Z", name) else ""


_VALUE = re.compile(r"""\s*(?:"([^"\\$]*)"|'([^'$]*)'|([^\s"'#&*!|>{\[$%@`][^#$]*?)?)\s*(?:(?<=\s)#.*)?\Z""")


def _config(path=None):
    """The `model:` block of ~/.hermes/config.yaml as {key: text}. None without
    the file or in a form this small reader does not know; so is a single value
    it does not know."""
    path = path or os.path.join(os.path.expanduser("~"), ".hermes", "config.yaml")
    got, inside, depth = None, False, None
    for line in _head(path, 1 << 20).splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if line[0] not in " \t":
            m = re.match(r"""["']?model["']?\s*:(.*)""", line)
            inside, depth = bool(m), None
            if not m:
                continue
            value = _VALUE.match(m.group(1))
            if got is not None or not value:        # twice, or `{...}` and the like
                return None
            got = {"default": _group(value)} if _group(value) else {}
        elif inside:
            m = re.match(r"""(\s+)["']?(\w+)["']?\s*:(.*)""", line)
            depth = len(m.group(1)) if m and depth is None else depth
            if m and len(m.group(1)) == depth:
                value = _VALUE.match(m.group(3))
                got[m.group(2)] = _group(value) if value else None
    return got


def _model_named(block):
    """model.default, or `model.model`, which Hermes takes for it."""
    return block["default"] if block.get("default", "") != "" else block.get("model", "")


def _same_model(name, active):
    """None: a path, which may be another spelling of the same model."""
    if name is None or not active:
        return None
    if name.rstrip("/") == active.rstrip("/"):
        return True
    return None if name[:1] in ("/", "~") else False


def config_state():
    """What a chat gets from config.yaml: True the model served on this Mac,
    False another server or none, "model" this Mac's server but another model,
    "file" no such file, None could not tell."""
    if not os.path.exists(os.path.expanduser("~/.hermes/config.yaml")):
        return "file"
    block = _config()
    if block is None or block.get("base_url", "") is None:
        return None
    if block.get("base_url", "").rstrip("/").replace("//localhost:", "//127.0.0.1:") != MODEL_URL:
        return False
    # a provider with a name of its own need not use base_url
    if (block.get("provider", "") or "").lower() not in (
            "", "auto", "custom", "ollama", "vllm", "llamacpp", "llama.cpp", "llama-cpp") \
            or block.get("provider", "") is None:
        return None
    return {True: True, False: "model", None: None}[_same_model(_model_named(block), active_model())]


def _free(path):
    n, name = 1, path
    while os.path.lexists(name):
        n += 1
        name = "%s-%d" % (path, n)
    return name


def set_model():
    """The command that gives the agent the model that is served here."""
    return "~/.local/bin/hermes config set model.default " + shlex.quote(active_model())


def steps(back=False):
    """How to get SUPPORTED, as lines, for this Mac as it is now. back: another
    version is here already."""
    hermes, verdict, _ = _elsewhere()
    state = config_state()
    if verdict == OK and not back:
        return ["Hermes Agent is on this Mac, but not where this app starts it. Run these in the",
                "Hermes Assistant folder:", "",
                "    mkdir -p ~/.local/bin", "    ln -s %s ~/.local/bin/hermes" % shlex.quote(hermes)
                ] + (["    " + set_model()] if state == "model" else []) + [
                "    ./install.sh", "",
                "Do not run `hermes update`: it installs the newest version."]
    home = os.path.expanduser("~")
    data = os.path.join(home, ".hermes")
    run = shlex.quote(hermes) if verdict == OTHER else "~/.local/bin/hermes"
    # the pinned installer cannot turn an existing checkout around (it fetches
    # the tag without storing it), so whatever is there stands aside
    aside = ["~/.hermes/hermes-agent"] if os.path.lexists(os.path.join(data, "hermes-agent")) else []
    sessions = glob.glob(os.path.join(glob.escape(data), "state.db*"))
    config = False
    before, after = [], []
    if back:
        # The gateway first: the installer starts it again when it finds a bot
        # token, and it must not write the session file while that is moved.
        # 0.18 must not open a state.db the newer one has written.
        before = [run + " gateway stop", "./install-services.sh --uninstall"]
        if _older(look(quick=True)[1]):
            sessions = []                 # 0.18 brings an older one up to date itself
        if sessions:
            aside.append("~/.hermes/state.db*")
        config = state is False
        if config:
            aside.append("~/.hermes/config.yaml")
    if aside:
        away = "~/" + os.path.relpath(_free(os.path.join(data, "before-" + SUPPORTED)), home)
        before += ["mkdir " + away, "mv %s %s/" % (" ".join(aside), away)]
    if config or state == "file":
        # before the installer: without a config.yaml it writes its own, which
        # names a model on the internet
        before += [] if os.path.isdir(data) else ["mkdir ~/.hermes"]
        before.append("cp config.yaml ~/.hermes/config.yaml")
        here = os.path.abspath(globals().get("__file__") or "")
        if os.path.isfile(here):
            ours = _config(os.path.join(os.path.dirname(os.path.dirname(here)), "config.yaml"))
        else:                             # update.sh feeds this file on stdin: no folder to look in
            ours = {"default": DEFAULT_MODEL}
        if _same_model(_model_named(ours or {}), active_model()) is False:
            state = "model"
    if state == "model":                  # the server answers for that one only
        after = [set_model()]
    out = ["To get Hermes Agent %s, run these in the Hermes Assistant folder in a terminal, one" % SUPPORTED,
           "after the other:", ""]
    out += ["    " + c for c in before + list(COMMANDS) + after + ["./install.sh"]]
    out += ["", "The checksum line must say OK; if it does not, stop there. The line after the",
            "installer must say %s. If the installer asks about the gateway, answer n." % SUPPORTED]
    if back:
        out += ["Only if you use Telegram, at the very end:", "",
                "    ~/.local/bin/hermes gateway install --force"]
    if back and sessions:
        out += ["", "0.18 cannot use a session file a newer version has written, so state.db (with",
                "state.db-wal and state.db-shm) moves away and the agent starts without its old",
                "sessions; the conversations in the dashboard stay. If you have a copy of state.db",
                "from before the update, put it back before ./install.sh."]
    elif sessions:
        out += ["", "If a newer Hermes Agent was on this Mac before, first move state.db, state.db-wal",
                "and state.db-shm out of ~/.hermes: 0.18 cannot use them."]
    if after:
        out += ["", "`config set` names the model this Mac serves, so that the agent asks for that one: a",
                "request for any other is refused."]
    if config:
        out += ["", "Your config.yaml does not use the model server on this Mac, so it moves away too and",
                "the one from this folder takes its place. Settings of your own can be copied over",
                "from the old one, but not its `model:` block."]
    return out + ["", "Do not run `hermes update`: it installs the newest version."]


def main(argv):
    if argv[:1] == ["steps"] and argv[1:] in ([], ["--back"]):
        print("\n".join(steps(back=bool(argv[1:]))))
        return 0
    if argv[:1] == ["check"] and argv[1:] in ([], ["--quick"]):
        verdict, version, why = look(quick=bool(argv[1:]))
        print(sentence(verdict, version, why))
        return EXIT[verdict]
    if argv == ["config"]:
        state = config_state()
        print("~/.hermes/config.yaml " + {
            True: "uses the model on this Mac.", False: "does not use the model on this Mac.",
            "model": "names another model than the one that is served on this Mac (%s)." % active_model(),
            "file": "is not there.", None: "could not be judged: see its `model:` block."}[state])
        return CONFIG_EXIT[state]
    if argv == ["model"]:
        print(active_model())
        return 0 if active_model() else 4
    if argv == ["set-model"]:
        print(set_model())
        return 0
    print("usage: hermes_version.py check [--quick] | steps [--back] | config | model | set-model", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
