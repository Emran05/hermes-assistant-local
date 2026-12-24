#!/usr/bin/env python3
"""The sandbox computer: exactly which docker commands may ever be built
(dashboard/sandbox_box.py). The lists below are typed in by hand; a change of a
flag must be made in both places, on purpose.

  * the two `run` lists, word for word, and the six other calls;
  * the image by its ID and containers by their full ID, never by a name;
  * no word that pulls, builds, removes or prunes images, volumes or networks;
  * what docker says it started is compared with what was asked for.
"""
import ast
import copy
import hashlib
import json
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get("HERMES_REPO") or os.path.dirname(os.path.dirname(os.path.dirname(_HERE)))
sys.path[:0] = [os.path.join(REPO, "tools", "tests", "lib"), os.path.join(REPO, "dashboard")]
os.environ.update(HERMES_TESTS_OFFLINE="1", HERMES_SBX_DOCKER="/x/docker", HERMES_SBX_SOCK="/x/docker.sock")
import fake_docker as fake  # noqa: E402
import sandbox_box as b  # noqa: E402

N = [0, 0]


def ck(name, cond, extra=""):
    N[0 if cond else 1] += 1
    print("  ok   %s" % name if cond else "  FAIL %s %r" % (name, extra))


IMG, SID, GID, BID = "sha256:" + "a" * 64, "0123456789ab", "1" * 64, "2" * 64
OWN = hashlib.sha256(os.path.realpath(b.HOME + "/.hermes/dashboard").encode()).hexdigest()[:12]
RUN = b.HOME + "/.hermes/dashboard/sandbox/run"
BASE = ["/x/docker", "--host", "unix:///x/docker.sock", "--config", b.HOME + "/.hermes/dashboard/sandbox/docker-config"]
GATE = BASE + [
    "run", "--rm", "-i", "--pull=never", "--name", "hermes-sbx-gate",
    "--label", "hermes.sandbox=1", "--label", "hermes.sandbox.data=" + OWN, "--label", "hermes.sandbox.session=" + SID,
    "--cidfile", RUN + "/gate.cid", "--hostname", "gate", "--network", "bridge", "--volume", "/s",
    "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--init",
    "--user", "10002:10001", "--pids-limit", "64", "--memory", "256m", "--memory-swap", "256m", "--cpus", "1",
    "--ulimit", "nofile=1024:1024", "--log-driver", "none", "--no-healthcheck", "--stop-timeout", "1",
    "--entrypoint", "/usr/bin/python3", IMG, "-I", "-S", "-u", "/opt/hermes/gate.py"]
BOX = BASE + [
    "run", "--rm", "-i", "--pull=never", "--name", "hermes-sbx",
    "--label", "hermes.sandbox=1", "--label", "hermes.sandbox.data=" + OWN, "--label", "hermes.sandbox.session=" + SID,
    "--cidfile", RUN + "/sbx.cid", "--hostname", "sandbox", "--network", "none", "--add-host", "sandbox:127.0.0.1",
    "--volumes-from", GID + ":ro",
    "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--init",
    "--user", "10001:10001", "--pids-limit", "2048", "--memory", "4g", "--memory-swap", "4g", "--cpus", "4",
    "--shm-size", "512m", "--ulimit", "core=0", "--ulimit", "nofile=4096:4096",
    "--tmpfs", "/tmp:rw,exec,nosuid,nodev,size=1536m,mode=1777",
    "--tmpfs", "/home/sbx:rw,noexec,nosuid,nodev,size=1g,uid=10001,gid=10001,mode=0700",
    "--tmpfs", "/run/sbx:rw,noexec,nosuid,nodev,size=16m,uid=10001,gid=10001,mode=0700",
    "--log-driver", "none", "--no-healthcheck", "--stop-timeout", "1", IMG]
FMT = ["--format", "{{json .}}"]

print("== the commands, word for word")
ALL = (("gate", b.gate_argv(IMG, SID, OWN, RUN), GATE),
       ("sandbox", b.box_argv(IMG, SID, OWN, RUN, GID), BOX),
       ("image", b.image_argv(IMG), BASE + ["image", "inspect"] + FMT + [IMG]),
       ("inspect", b.inspect_argv(BID), BASE + ["inspect"] + FMT + [BID]),
       ("step", b.exec_argv(BID), BASE + ["exec", "-i", "--user", "10001:10001", "--workdir", "/home/sbx", BID,
                                          "/usr/bin/python3", "-I", "-S", "/opt/hermes/client.py"]),
       ("kill", b.kill_argv([BID, GID]), BASE + ["kill", BID, GID]),
       ("rm", b.rm_argv([BID, GID]), BASE + ["rm", "-f", "-v", BID, GID]),
       ("ps", b.ps_argv(OWN), BASE + ["ps", "-aq", "--no-trunc", "--filter", "label=hermes.sandbox=1",
                                      "--filter", "label=hermes.sandbox.data=" + OWN]))
for name, got, want in ALL:
    ck(name, got == want, [(g, w) for g, w in zip(got + [""] * 9, want + [""] * 9) if g != w][:3])
ck("this dashboard's own mark", b.own_tag(b.DATA_DIR) == OWN and b.RUN_DIR == RUN)

print("== words that may not be in them")
FORBIDDEN = {"pull", "build", "buildx", "cp", "logs", "volume", "network", "system", "prune", "login", "compose", "push", "commit",
             "save", "load", "rmi", "-p", "-P", "--publish", "--privileged", "--cap-add", "--device", "--mount", "--pid", "--ipc",
             "--userns", "--env", "-e", "--env-file", "--gpus", "--restart", "-d", "--detach", "host"}
for name, got, _ in ALL:
    ck(name, not FORBIDDEN & set(got[len(BASE):]), FORBIDDEN & set(got[len(BASE):]))
    ck(name + ": the engine's socket only for our own call", sum("docker.sock" in w for w in got) == 1)
runs = GATE[len(BASE):] + BOX[len(BASE):]
ck("no folder of this Mac goes in", [w for w in runs if w.startswith(b.HOME)] == [RUN + "/gate.cid", RUN + "/sbx.cid"]
   and [runs[i + 1] for i, w in enumerate(runs) if w in ("--volume", "-v")] == ["/s"])
src = open(os.path.join(REPO, "dashboard", "sandbox_box.py"), encoding="utf-8").read()
aux = open(os.path.join(REPO, "dashboard", "aux_sandbox.py"), encoding="utf-8").read()
bad = []
for f, text in (("sandbox_box.py", src), ("aux_sandbox.py", aux)):
    for n in ast.walk(ast.parse(text)):
        if isinstance(n, ast.keyword) and n.arg == "shell":
            bad.append((f, n.value.lineno))
ck("nothing goes through a shell", not bad and "os.system" not in src + aux and "os.popen" not in src + aux, bad)
starts = {f.name for f in ast.parse(aux).body if isinstance(f, ast.FunctionDef)
          for n in ast.walk(f) if isinstance(n, ast.Attribute) and n.attr in ("Popen", "check_output")}
ck("the loop starts no program by itself", not starts, starts)

print("== only full IDs")
for name, f in (("a tag for an image", lambda: b.gate_argv("hermes-sandbox:1", SID, OWN, RUN)),
                ("a name for a container", lambda: b.exec_argv("hermes-sbx")),
                ("a short ID", lambda: b.kill_argv(["1" * 12])),
                ("one bad among good ones", lambda: b.rm_argv([GID, "--force"])),
                ("a line break after an ID", lambda: b.kill_argv([GID + "\n"])),
                ("a line break after an image", lambda: b.image_argv(IMG + "\n")),
                ("nothing", lambda: b.rm_argv([])), ("no gate", lambda: b.box_argv(IMG, SID, OWN, RUN, None)),
                ("a flag as the image", lambda: b.image_argv("--help")),
                ("a flag as a label", lambda: b.gate_argv(IMG, "x --privileged", OWN, RUN)),
                ("capital letters", lambda: b.inspect_argv("A" * 64))):
    try:
        ck("refused: " + name, False, f())
    except ValueError:
        ck("refused: " + name, True)
ck("an empty ID is skipped, the other one is used", b.kill_argv([None, GID]) == BASE + ["kill", GID])

print("== what docker says it started")
G = fake.inspected(GID, GATE[len(BASE):])
B = fake.inspected(BID, BOX[len(BASE):])


def fits(d, role="box", **k):
    return b.started_ok(json.dumps(d), role, k.get("img", IMG), k.get("sid", SID))


ck("both as asked", fits(G, "gate") and fits(B))
ck("another way to write no-new-privileges", all(fits(dict(copy.deepcopy(B), HostConfig=dict(B["HostConfig"], SecurityOpt=[x])))
                                                for x in ("no-new-privileges:true", "no-new-privileges=true")))
MUST = (("Image", "sha256:" + "b" * 64), ("Name", "/other"), ("Config.User", "0:0"), ("Config.User", ""),
        ("Config.Labels", None), ("Config.Labels", {}), ("Mounts", []), ("Mounts", None), ("HostConfig", None),
        ("HostConfig.NetworkMode", "host"), ("HostConfig.NetworkMode", "default"), ("HostConfig.NetworkMode", "container:x"),
        ("HostConfig.Privileged", True), ("HostConfig.Privileged", None),
        ("HostConfig.CapDrop", None), ("HostConfig.CapDrop", []), ("HostConfig.CapDrop", ["ALL", "x"]), ("HostConfig.CapAdd", ["NET_ADMIN"]),
        ("HostConfig.ReadonlyRootfs", False), ("HostConfig.SecurityOpt", None), ("HostConfig.SecurityOpt", []),
        ("HostConfig.SecurityOpt", ["no-new-privileges:false"]), ("HostConfig.SecurityOpt", ["no-new-privileges", "seccomp=unconfined"]),
        ("HostConfig.SecurityOpt", ["no-new-privileges", "apparmor:unconfined"]), ("HostConfig.SecurityOpt", [5]),
        ("HostConfig.Binds", ["/x:/x"]), ("HostConfig.PortBindings", {"80/tcp": [{}]}), ("HostConfig.Devices", [{"PathOnHost": "/dev/kvm"}]),
        ("HostConfig.PidMode", "host"), ("HostConfig.PidMode", None), ("HostConfig.IpcMode", "host"), ("HostConfig.UsernsMode", "host"),
        ("HostConfig.PidsLimit", 0), ("HostConfig.PidsLimit", None), ("HostConfig.Memory", 0), ("HostConfig.Memory", "4g"),
        ("HostConfig.MemorySwap", -1), ("HostConfig.MemorySwap", None), ("HostConfig.NanoCpus", 0), ("HostConfig.AutoRemove", False),
        ("HostConfig.Tmpfs", {"/tmp": "exec"}), ("HostConfig.PublishAllPorts", True), ("HostConfig.GroupAdd", ["0"]),
        ("HostConfig.DeviceRequests", [{"Driver": "x"}]), ("HostConfig.DeviceCgroupRules", ["a *:* rwm"]),
        ("HostConfig.Mounts", [{"Type": "bind", "Source": "/x", "Target": "/x"}]), ("HostConfig.Links", ["/a:/b"]),
        ("HostConfig.IpcMode", "shareable"), ("HostConfig.IpcMode", "container:x"), ("HostConfig.UTSMode", "host"),
        ("HostConfig.CgroupnsMode", "host"), ("HostConfig.MaskedPaths", []), ("HostConfig.MaskedPaths", None),
        ("HostConfig.LogConfig", {"Type": "json-file"}), ("HostConfig.LogConfig", None))


def changed(d, path, v):
    d = copy.deepcopy(d)
    at, keys = d, path.split(".")
    for k in keys[:-1]:
        at = at[int(k) if k.isdigit() else k]
    at[int(keys[-1]) if keys[-1].isdigit() else keys[-1]] = v
    return d


for role, d in (("gate", G), ("box", B)):
    for path, v in MUST:
        ck("%s, refused: %s = %r" % (role, path, v if len(str(v)) < 60 else "another"), not fits(changed(d, path, v), role))
    for lab, v in (("hermes.sandbox", "0"), ("hermes.sandbox.data", "b" * 12), ("hermes.sandbox.session", "b" * 12)):
        ck("%s, refused: label %s" % (role, lab), not fits(changed(d, "Config.Labels", dict(d["Config"]["Labels"], **{lab: v})), role))
    for k, v in (("Type", "bind"), ("Destination", "/etc"), ("RW", role == "box"), ("RW", None)):
        ck("%s, refused: the shared folder's %s = %r" % (role, k, v), not fits(changed(d, "Mounts.0." + k, v), role))
    ck("%s, refused: a second folder" % role, not fits(changed(d, "Mounts", d["Mounts"] * 2), role))
    ck("%s, refused: another image or session was asked for" % role, not fits(d, role, img="sha256:" + "c" * 64)
       and not fits(d, role, sid="c" * 12))
ck("refused: the sandbox with a network, the guard without", not fits(changed(B, "HostConfig.NetworkMode", "bridge"))
   and not fits(changed(G, "HostConfig.NetworkMode", "none"), "gate"))
ck("refused: another name for this Mac", not fits(changed(B, "HostConfig.ExtraHosts", ["sandbox:127.0.0.1", "host.docker.internal:host-gateway"]))
   and not fits(changed(B, "HostConfig.ExtraHosts", None)))
ck("refused: another program as the guard", not fits(changed(G, "Config.Entrypoint", ["/bin/sh"]), "gate")
   and not fits(changed(G, "Config.Cmd", ["-c", "x"]), "gate") and not fits(changed(G, "Config.Cmd", None), "gate"))
ck("one is not the other", not fits(G, "box") and not fits(B, "gate") and not fits(B, "x"))
ck("garbage", not any(b.started_ok(x, "box", IMG, SID) for x in (None, b"", "{", "[]", "null", "5", b"\xff", "[" * 100000)))

print("== the image")
I = {"Id": IMG, "Config": {"Labels": {"hermes.sandbox.image": "1", "hermes.sandbox.proto": "1"}}}
ck("ours", b.image_ok(json.dumps(I), IMG))
for name, d in (("another ID", dict(I, Id="sha256:" + "b" * 64)), ("without marks", {"Id": IMG, "Config": {"Labels": None}}),
                ("another protocol", {"Id": IMG, "Config": {"Labels": {"hermes.sandbox.image": "1", "hermes.sandbox.proto": "2"}}}),
                ("no configuration", {"Id": IMG}), ("a list", [I])):
    ck("refused: " + name, not b.image_ok(json.dumps(d), IMG))
ck("garbage is no image", not b.image_ok(b"\x00", IMG) and not b.image_ok(None, IMG))

print("== may we remove it")
for name, d, want in (("the guard", G, True), ("the sandbox", B, True), ("another name", changed(B, "Name", "/hermes-sbx-2"), False),
                      ("no labels", changed(B, "Config.Labels", None), False),
                      ("another dashboard's", changed(B, "Config.Labels", {"hermes.sandbox": "1", "hermes.sandbox.data": "f" * 12}), False)):
    ck(name, b.is_ours(json.dumps(d), OWN) is want)
ck("of this session only, when asked", b.is_ours(json.dumps(B), OWN, SID) and not b.is_ours(json.dumps(B), OWN, "c" * 12))

print("TESTS %d passed %d failed" % tuple(N))
sys.exit(1 if N[1] else 0)
