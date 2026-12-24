#!/usr/bin/env python3
"""Settings audit 2026-12-21, key "autonomy", the server halves.

  * "Review & re-trust" of a policy file that is not a policy (a syntax error,
    or JSON that is not an object) is refused, and neither the file, its
    signature nor the last good signed copy is touched. It used to sign the
    broken bytes and overwrite that copy.
  * A policy file that could not be READ is tried again on every load: giving
    it its read permission back leaves its mtime alone, so the error used to
    stay until the file was touched or the dashboard restarted, and every save
    was refused over a file that was fine. While it cannot be read the last good
    policy still applies and nothing is trusted.
  * The same file after a RESTART: the new process has no good policy in memory, so
    the Never entries of the last signed copy apply, and nothing else of it. They
    used to fall back to the shipped Ask. A copy that is not what was signed is
    not used.
  * A Shortcuts request that waited while its class was set to Never is refused
    when it is approved, as a new request is, and nothing runs. The approval used
    to run it. GET /api/shortcuts carries the tier of each waiting request.
  * GET /api/watchtower says when the evening wrap can never be sent
    (`evening_warning`), so the card shows it after a reload too, not only in
    the answer to the save that caused it.

Drives the REAL permissions.py on a throwaway HOME, the real aux_shortcuts.py
handlers over it (lifted out by AST; no `shortcuts` binary, nothing spawned) and
the real aux_watchtower.py handlers (see _wt_harness.py).
"""
import ast
import importlib.util
import json
import os
import secrets
import shutil
import sys
import tempfile
import threading
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _wt_harness as H  # noqa: E402

check = H.check


def read(p):
    try:
        with open(p, "rb") as f:
            return f.read()
    except OSError:
        return None


def policy_half():
    home = tempfile.mkdtemp(prefix="hermes-settings-autonomy-")
    before = os.environ.get("HOME")
    os.environ["HOME"] = home
    try:
        import permissions as P
        ok = P.permissions_set({"op": "set_class", "class": "git-destructive", "tier": "never"})
        check("a good policy is saved and signed", ok.get("ok") is True and read(P.SIGNED_COPY), ok)
        good = read(P.PERM_FILE)
        for name, raw in (("a syntax error", b'{"classes": {"x": "ask",}\n'), ("a JSON list", b"[1, 2]")):
            with open(P.PERM_FILE, "wb") as f:
                f.write(raw)
            sha = P.permissions_payload().get("sha")
            files = [P.SIGNED_COPY, P.SIDECAR, P.PERM_FILE]
            was = [read(p) for p in files]
            r = P.permissions_set({"op": "retrust", "sha": sha})
            check(name + ": re-trust is refused, in words", r.get("ok") is False and r.get("_status") == 422 and
                  r.get("error") == "the policy file cannot be read, so nothing was signed", r)
            check(name + ": the file, its signature and the last good copy are untouched",
                  [read(p) for p in files] == was and was[0] == good, r)
            check(name + ": it is still untrusted", P.permissions_payload().get("trusted") is False)
        with open(P.PERM_FILE, "wb") as f:
            f.write(good.replace(b'"version"', b'"edited_by": "hand",\n  "version"'))
        r = P.permissions_set({"op": "retrust", "sha": P.permissions_payload().get("sha")})
        check("a readable file edited by hand can still be re-trusted", r.get("ok") is True and
              P.permissions_payload().get("trusted") is True, r)
        unreadable(P)
        restarted(P)
        shortcuts(P)
    finally:
        if before is not None:
            os.environ["HOME"] = before
        shutil.rmtree(home, ignore_errors=True)


def unreadable(P):
    chmod = {"pattern_key": "world/other-writable permissions", "command": "chmod 777 out.txt"}
    r = P.permissions_set({"op": "set_class", "class": "file-perms", "tier": "never"})
    was = P.permissions_payload()
    mtime = os.stat(P.PERM_FILE).st_mtime_ns

    # a read that fails (mode 0 would not stop root, so the open itself is refused)
    def refuse(path, *a, **k):
        if str(path) == str(P.PERM_FILE):
            raise PermissionError(13, "Permission denied", str(path))
        return open(path, *a, **k)
    P._STATE["mtime"] = None                       # as after any change to the file
    P.open = refuse
    try:
        r = P.permissions_payload()
        check("a file that cannot be read is not trusted, and says why",
              r.get("trusted") is False and str(r.get("policy_error")).startswith("unreadable"), r.get("policy_error"))
        check("...while the last good policy still applies", P.decide(chmod)["tier"] == "never", P.decide(chmod))
    finally:
        del P.open
    r = P.permissions_payload()
    check("...and once it can be read it is, though its mtime never changed",
          os.stat(P.PERM_FILE).st_mtime_ns == mtime and r.get("trusted") is True and
          not r.get("policy_error") and r.get("sha") == was.get("sha"), (r.get("trusted"), r.get("policy_error")))
    r = P.permissions_set({"op": "set_class", "class": "file-perms", "tier": "ask"})
    check("...so a save is taken again", r.get("ok") is True, r)


def restarted(P):
    """A new process over the same folder: permissions.py loaded again from disk."""
    keep = read(P.PERM_FILE)
    sql, chmod = {"pattern_key": "SQL DROP"}, {"pattern_key": "world/other-writable permissions"}
    one = "shortcuts-run:Wipe disk"

    def fresh():
        spec = importlib.util.spec_from_file_location("permissions_again", P.__file__)
        Q = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(Q)
        return Q

    def tiers(Q):
        """What applies to: a class set to Never, one set to Auto, a pattern set to
        Never, and a shipped Never that the owner had set to Ask."""
        pay = Q.permissions_payload()
        rows = {r["id"]: r["tier"] for r in pay["classes"]}
        return pay, (Q.decide(sql)["tier"], rows["file-perms"], Q.decide(chmod)["tier"],
                     Q.decide({"pattern_key": one})["tier"], rows["credential-write"])
    for op in ({"op": "set_class", "class": "sql-destructive", "tier": "never"},
               {"op": "set_class", "class": "file-perms", "tier": "auto"},
               {"op": "set_class", "class": "credential-write", "tier": "ask"},
               {"op": "set_pattern", "pattern": one, "tier": "never"}):
        r = P.permissions_set(op)
        check("restart: set up %s" % (op.get("class") or op["op"]), r.get("ok") is True, r)
    good = read(P.PERM_FILE)
    pay, t = tiers(fresh())
    check("restart: with a good file every tier is the owner's", pay.get("trusted") is True and
          (t[0], t[1], t[3], t[4]) == ("never", "auto", "never", "ask"), t)
    for name, raw in (("a syntax error", good + b","), ("a JSON list", b"[]"), ("an empty file", b"")):
        with open(P.PERM_FILE, "wb") as f:
            f.write(raw)
        pay, t = tiers(fresh())
        check("restart: %s keeps every Never, trusts no Auto, loosens no shipped Never" % name,
              pay.get("trusted") is False and t == ("never", "ask", "ask", "never", "never"), t)
    copy = read(P.SIGNED_COPY)
    with open(P.SIGNED_COPY, "wb") as f:                 # not what was signed: not used
        f.write(copy.replace(b'"never"', b'"auto"'))
    pay, t = tiers(fresh())
    check("restart: a signed copy that was changed is not used", pay.get("trusted") is False and
          t == ("ask", "ask", "ask", "ask", "never"), t)
    for path, raw in ((P.SIGNED_COPY, copy), (P.PERM_FILE, keep)):
        with open(path, "wb") as f:
            f.write(raw)
    P._STATE["mtime"] = None
    r = P.permissions_set({"op": "retrust", "sha": P.permissions_payload().get("sha")})
    check("restart: put back", r.get("ok") is True, r)


def shortcuts(P):
    path = os.path.join(H.REPO, "dashboard", "aux_shortcuts.py")
    want = {"shortcuts_run_handler", "_sb_redeem", "_sb_finish_run", "_sb_pending_list", "_sb_tier", "_sb_sweep_tickets"}
    with open(path, encoding="utf-8") as f:
        tree = ast.parse(f.read(), filename=path)
    fns = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in want]
    ran, audits, records = [], [], []
    ns = {"time": time, "secrets": secrets, "SB_CLASS": "shortcuts-run", "SB_TICKET_TTL": 300, "SB_TICKET_PURGE": 900, "SB_IN_CAP": 16384,
          "SB_REC_CAP": 2000, "_SB_LOCK": threading.Lock(), "_SB_TICKETS": {}, "_sb_perm": P,
          "_sb_resolve": lambda b: ({"id": "U-1", "name": "Morning"}, None),
          "_sb_load_config": lambda: {"exposed": {"U-1": True}},
          "_sb_audit": lambda src, pk, cmd, v, action, *a: audits.append(action),
          "_sb_record": lambda *a, **k: records.append(a), "_sb_metric": lambda **k: None,
          "recorder_record_local": lambda *a, **k: {"ok": True},
          "_sb_execute": lambda sid, inp: (ran.append(sid) or {"outcome": "done", "name": "Morning", "rc": 0,
                                                               "output": "", "error": "", "duration_s": 0.1})}
    exec(compile(ast.Module(body=fns, type_ignores=[]), path, "exec"), ns)

    def post(**body):
        r = ns["shortcuts_run_handler"](H.Ctx(body=body))
        return r if isinstance(r, tuple) else (r, 200)

    def tier(t):
        r = P.permissions_set({"op": "set_class", "class": "shortcuts-run", "tier": t})
        assert r.get("ok") is True, r

    def waiting():
        return [p.get("tier") for p in ns["_sb_pending_list"]()]
    ask = [post(id="U-1", source="agent")[0]["ticket"] for _ in range(3)]
    r, code = post(ticket=ask[0], approved=True)
    check("Shortcuts: an approval under Ask runs", code == 200 and r.get("ok") is True and ran == ["U-1"], (r, code))
    check("Shortcuts: the waiting ones say Ask", waiting() == ["ask", "ask"], waiting())
    tier("never")
    new, code_new = post(id="U-1", source="agent")
    check("Shortcuts: under Never a new request is refused", code_new == 403 and new.get("blocked") is True, new)
    check("Shortcuts: ...the waiting ones say so", waiting() == ["never", "never"], waiting())
    del audits[:], records[:]
    r, code = post(ticket=ask[1], approved=True)
    check("Shortcuts: ...approving one is refused in the same words", (r, code) == (new, code_new), (r, code))
    check("Shortcuts: ...and nothing runs", ran == ["U-1"], ran)
    check("Shortcuts: ...on the record as blocked, never as approved", audits == ["auto-denied"] and
          [x[4] for x in records] == ["blocked"], (audits, records))
    r, code = post(ticket=ask[1], approved=True)
    check("Shortcuts: ...and the request is spent", code != 200 and r.get("ok") is False and ran == ["U-1"], (r, code))
    r, code = post(ticket=ask[2], approved=False)
    check("Shortcuts: a Deny still works", code == 200 and r.get("status") == "denied" and ran == ["U-1"], (r, code))
    tier("ask")


def watchtower_half():
    g, _home, data = H.load()
    wt = os.path.join(data, "watchtower.json")

    def warning(evening, quiet):
        H.wj(wt, {"master": {"briefings": True, "news": True}, "evening": evening, "quiet_hours": quiet})
        return g["watchtower_get_handler"](H.Ctx()).get("evening_warning", "(missing)")

    q = {"start": "22:00", "end": "07:00"}
    late = warning({"enabled": True, "hour": 22, "minute": 30}, q)
    check("GET says a 10:30 PM wrap will never be sent", "will never be sent" in late, late)
    check("...and says nothing for a wrap at 6 PM", warning({"enabled": True, "hour": 18, "minute": 0}, q) == "")
    check("...or for one that is off", warning({"enabled": False, "hour": 22, "minute": 30}, q) == "")


if __name__ == "__main__":
    print("settings autonomy: the policy file and the evening wrap")
    policy_half()
    watchtower_half()
    H.finish()
