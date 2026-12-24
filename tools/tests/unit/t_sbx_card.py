#!/usr/bin/env python3
"""The sandbox-computer card, from serve's request to the start.

Only one thing may start the sandbox computer from a chat: the owner's Approve
on the card with exactly the key ["sandbox-computer"], after serve took it.
Driven through the REAL hermes_rpc.run_turn and _Approvals and the real Trust
policy, against the pretend serve of t_b01_approval_gate.py:

  * Approve calls the hook once, with the card's own words, after serve's answer;
  * Deny, no answer in time, a Stop, a card serve had already dropped, two cards
    at once and a lost answer do not;
  * another key, a second key beside it, or a goal's text in another card do not;
  * a Trust "auto" (even signed and hand-written) is still a card; "never" is a no;
  * a second request in the same turn is denied and never shown;
  * a hook that breaks says so in the reply, and the turn goes on.

No dashboard, no serve, no model, no docker, no network.
"""
import json
import os
import sys
import time

_HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, _HERE)
import t_b01_approval_gate as B01          # noqa: E402  (its FakeServe and Turn; throwaway HOME)

rpc, perm, wait_until = B01.rpc, B01.perm, B01.wait_until
KEY = "sandbox-computer"
GOAL = "Find the opening hours of the city library on example.org."
STARTS = "The sandbox computer starts when this reply ends."
PASSES, FAILS, CALLS = [0], [], []


def check(name, cond, extra=""):
    if cond:
        PASSES[0] += 1
        print("  ok   " + name)
    else:
        FAILS.append(name)
        print("  FAIL " + name + (("  <- " + ascii(extra)[:600]) if extra != "" else ""))


def hook(goal, job):
    CALLS.append((goal, job))
    return STARTS


def click(turn, choice, owner=True):
    """The dashboard window's click, through server.py's own decision."""
    return B01.chat_approve(turn.job, {"job": "job-1", "choice": choice,
                                       "approval_id": (turn.card() or {}).get("approval_id")},
                            owner=lambda: owner)


def begin(goal=GOAL, key=KEY):
    CALLS.clear()
    fake = B01.FakeServe()
    turn = B01.Turn(fake)
    fake.ask(goal, pattern_key=key)
    return fake, turn


def reply(turn):
    turn.end()
    return str(turn.job.get("reply") or "")


# --------------------------------------------------------------------------
def through_a_turn():
    print("one turn")
    B01.reset_policy()
    fake, turn = begin()
    check("the card comes up, asking", wait_until(lambda: turn.card() is not None)
          and turn.card()["_policy"]["tier"] == "ask", turn.job)
    check("...with the goal exactly", turn.card()["command"] == GOAL)
    check("...and nothing has started", CALLS == [] and fake.responds() == [])
    body, code = click(turn, "approve", owner=False)
    check("a yes that does not come from the window is refused, and the card stays",
          code == 403 and body.get("error") == "owner_only" and turn.card() is not None, (code, body))
    body, code = click(turn, "approve")
    check("the owner's yes is taken", code == 200, (code, body))
    check("serve gets one 'once'", wait_until(lambda: CALLS != [])
          and [p["choice"] for p in fake.responds()] == ["once"], fake.responds())
    fake.ask("Look up something else on example.net.", pattern_key=KEY)
    check("a second request in the same turn is denied",
          wait_until(lambda: len(fake.resolved) == 2) and fake.resolved[1][1] == "deny", fake.resolved)
    check("...and was never shown", turn.card() is None
          and [r["action"] for r in B01.audit_rows()] == ["asked", "user-approve", "auto-denied"],
          B01.audit_rows())
    log = json.dumps(B01.audit_rows())
    check("the log of permissions holds what was decided, not the goal",
          '"pattern_key": "sandbox-computer"' in log and "opening hours" not in log
          and "example" not in log, log)
    text = reply(turn)
    check("the hook ran once, with this goal and this job", CALLS == [(GOAL, turn.job)], CALLS)
    check("its sentence is in the reply", STARTS in text, text)
    check("...and so is why the second one did not run, without blaming the Trust policy",
          "A second request for the sandbox computer in the same turn was denied. No card was shown." in text
          and "Trust policy" not in text, text)
    fake, turn = begin()
    check("the next turn may ask again", wait_until(lambda: turn.card() is not None))
    click(turn, "deny")
    wait_until(lambda: fake.resolved)
    text = reply(turn)
    check("Deny starts nothing", CALLS == [] and fake.resolved == [(GOAL, "deny")] and STARTS not in text, text)

    # aux_sandbox.py drops the goal when the turn was stopped or failed
    # (t_sbx_rules.py), so the reply may not go on saying that it starts.
    for what, end in (("stopped", lambda f, t: rpc.request_stop(t.job)),
                      ("failed", lambda f, t: f.events.append(
                          {"type": "message.complete", "session_id": "sid-1",
                           "payload": {"text": "half", "status": "error"}}))):
        fake, turn = begin()
        wait_until(lambda: turn.card() is not None)
        click(turn, "approve")
        wait_until(lambda: CALLS != [])
        end(fake, turn)
        turn.t.join(20)
        text = str(turn.job.get("reply") or "")
        check("approved, then the turn is %s: the reply says it does not start" % what,
              turn.job.get("ok") is False and STARTS not in text
              and text.count(rpc.SANDBOX_DROPPED) == 1, (turn.job.get("ok"), text))

    # Stop lands while the agent's own end is already on its way: the turn ends
    # as "complete", and the owner still said Stop.
    fake, turn = begin()
    wait_until(lambda: turn.card() is not None)
    click(turn, "approve")
    wait_until(lambda: CALLS != [])
    kind = rpc.request_stop(turn.job)
    text = reply(turn)
    check("Stop while the reply ends: the reply says it does not start", kind == "post"
          and turn.job.get("ok") is True and STARTS not in text
          and text.count(rpc.SANDBOX_DROPPED) == 1, (kind, turn.job.get("ok"), text))

    fake, turn = begin()
    wait_until(lambda: turn.card() is not None)
    fake.finish()
    turn.t.join(5)
    check("a turn that ends with the card up starts nothing", CALLS == []
          and fake.resolved == [(GOAL, "deny")], fake.resolved)

    for what, key in (("another key", "sandbox-computer-x"), ("a dangerous command", "recursive delete"),
                      ("upper case", "Sandbox-Computer"), ("no key", "")):
        fake, turn = begin(key=key)
        wait_until(lambda: turn.card() is not None)
        click(turn, "approve")
        wait_until(lambda: fake.resolved)
        turn.end()
        check("an approved card with %s does not start it" % what,
              CALLS == [] and fake.resolved == [(GOAL, "once")], (CALLS, fake.resolved))


def trust():
    print("Trust")
    B01.reset_policy()
    fake, turn = begin()
    wait_until(lambda: turn.card() is not None)
    turn.end()
    with open(perm.PERM_FILE, "w") as f:
        json.dump({"classes": {KEY: "auto"}, "patterns": {KEY: "auto"}}, f)
    try:
        perm._save({"classes": {KEY: "auto"}, "patterns": {KEY: "auto"}})
    except Exception:
        pass
    perm._STATE.update(mtime=None)
    v = perm.decide({"command": GOAL, "pattern_key": KEY, "pattern_keys": [KEY]})
    check("the policy itself never says auto", v["tier"] == "ask", v)
    real = rpc._perm
    rpc._perm = type("Auto", (), {"decide": staticmethod(lambda p: {"tier": "auto", "reason": "x"}),
                                  "audit": staticmethod(real.audit)})
    try:
        fake, turn = begin()
        check("and if it did, it would still be a card",
              wait_until(lambda: turn.card() is not None) and CALLS == [] and fake.responds() == [])
        fake2, turn2 = fake, turn
        click(turn2, "deny")
        turn2.end()
        fake, turn = begin(key="recursive delete")
        check("...while other cards keep their auto", wait_until(lambda: fake.resolved == [(GOAL, "once")])
              and CALLS == [], fake.resolved)
        turn.end()
    finally:
        rpc._perm = real
    B01.reset_policy({KEY: "never"})
    fake, turn = begin()
    check("Never: no card, a no", wait_until(lambda: fake.resolved == [(GOAL, "deny")])
          and turn.card() is None and CALLS == [], fake.resolved)
    text = reply(turn)
    check("...and the reply says the policy did it", "Your Trust policy blocked" in text, text)
    B01.reset_policy()


# --------------------------------------------------------------------------
class Serve(object):
    """Only approval.respond, one answer at a time."""

    def __init__(self):
        self.sent, self.n, self.boom, self.before = [], 1, None, None

    def call(self, method, params, timeout=30, on_sent=None):
        assert method == "approval.respond", method
        if self.before:
            self.before()
        self.sent.append((params["choice"], bool(params.get("all"))))
        if self.boom and params["choice"] != "deny":
            raise self.boom
        return {"resolved": self.n}


def mirror(keys=(KEY,), job=None, auto=None, goal=GOAL):
    CALLS.clear()
    job = job if job is not None else {"id": "j", "state": "running"}
    notices, srv = [], Serve()
    a = rpc._Approvals(srv, "sid", job, notices, lambda: {})
    a.add({"command": goal, "pattern_key": keys[0], "pattern_keys": list(keys)},
          {"tier": "ask", "reason": ""}, auto)
    return a, srv, job, notices


def yes(a, job, choice="approve"):
    a.answer(choice, (job.get("approval") or {}).get("approval_id"))


def the_mirror():
    print("the ways it does not start")
    a, srv, job, notes = mirror()
    yes(a, job)
    check("approve: once", CALLS == [(GOAL, job)] and srv.sent == [("once", False)] and notes == [STARTS])
    yes(a, job)
    a.answer("approve", "made-up")
    check("a click after that does nothing", len(CALLS) == 1 and len(srv.sent) == 1)

    a, srv, job, notes = mirror()
    srv.before = lambda: check("serve hears it before the hook does", CALLS == [])
    yes(a, job)
    check("...and then the hook runs", len(CALLS) == 1)

    a, srv, job, notes = mirror()
    for choice in ("once", "always", "session", "", None, "Approve"):
        yes(a, job, choice)
    a.answer("approve", None)
    a.answer("approve", "00")
    check("other words and other card ids are not an answer", CALLS == [] and srv.sent == [])

    a, srv, job, notes = mirror()
    srv.n = 0
    yes(a, job)
    check("serve had already dropped it: not started, and the reply says so",
          CALLS == [] and any("did not run" in n for n in notes), notes)

    a, srv, job, notes = mirror()
    srv.boom = rpc.WSError("gone")
    yes(a, job)
    check("the answer got lost on the way: not started", CALLS == [] and srv.sent[-1] == ("deny", True), srv.sent)

    a, srv, job, notes = mirror()
    a.q[0]["_ts"] = time.time() - 100000
    aid = job["approval"]["approval_id"]
    a.settle()
    a.answer("approve", aid)
    check("nobody answered in time, then a late click: not started",
          CALLS == [] and srv.sent == [("deny", False)], srv.sent)

    a, srv, job, notes = mirror()
    aid = job["approval"]["approval_id"]
    rpc.request_stop(job)
    a.answer("approve", aid)
    check("the owner pressed Stop before the click left: not started",
          CALLS == [] and srv.sent == [("deny", False)], srv.sent)
    a, srv, job, notes = mirror(job={"id": "j", "state": "running", "stop_requested": True})
    check("...asked for after Stop: no card", CALLS == [] and not job.get("approval")
          and srv.sent == [("deny", False)])
    a, srv, job, notes = mirror(job={"id": "j", "state": "running", "no_human": True})
    check("a background draft: no card", CALLS == [] and not job.get("approval")
          and srv.sent == [("deny", False)])

    for keys in ((KEY, "recursive delete"), ("recursive delete", KEY), (KEY, KEY)):
        a, srv, job, notes = mirror(keys)
        yes(a, job)
        check("keys %s: approved, not started" % (list(keys),), CALLS == [] and srv.sent == [("once", False)])
    CALLS.clear()
    a = rpc._Approvals(Serve(), "sid", {"id": "j"}, [], lambda: {})
    a.add({"command": GOAL, "pattern_key": KEY}, {"tier": "ask"})
    yes(a, a.job)
    check("only the single key without the list: not started", CALLS == [])

    a, srv, job, notes = mirror()
    a.add({"command": "rm -rf ~/x", "pattern_key": "recursive delete",
           "pattern_keys": ["recursive delete"]}, {"tier": "ask"})
    check("two cards at once: both denied, nothing started",
          CALLS == [] and srv.sent == [("deny", True)] and not job.get("approval"), srv.sent)

    a, srv, job, notes = mirror()
    yes(a, job, "deny")
    a.add({"command": GOAL, "pattern_key": KEY, "pattern_keys": [KEY]}, {"tier": "ask"})
    check("asked again after a no: denied unseen", CALLS == [] and not job.get("approval")
          and srv.sent == [("deny", False)] * 2, srv.sent)
    a, srv, job, notes = mirror(auto="once")
    check("a Trust auto: a card", job.get("approval") and srv.sent == [] and CALLS == [])
    a.add({"command": GOAL, "pattern_key": KEY, "pattern_keys": [KEY]}, {"tier": "auto"}, "once")
    check("...and a second one with auto does not slip past it", CALLS == []
          and "once" not in [c for c, _all in srv.sent], srv.sent)
    a, srv, job, notes = mirror(auto="deny")
    check("a Trust never stays a no", CALLS == [] and srv.sent == [("deny", False)])

    print("a start that fails")
    failed = "The sandbox computer could not be started."
    for what, fn in (("breaks", lambda g, j: 1 / 0), ("says nothing", lambda g, j: None)):
        rpc.SANDBOX_HOOK = fn
        a, srv, job, notes = mirror()
        yes(a, job)
        check("a hook that %s: the reply says it did not start" % what, notes == [failed], notes)
    rpc.SANDBOX_HOOK = None
    a, srv, job, notes = mirror()
    yes(a, job)
    check("no sandbox computer in this dashboard: approved, nothing happens",
          notes == [] and srv.sent == [("once", False)])


def main():
    check("nothing is set at load", rpc.SANDBOX_HOOK is None)
    check("the sentence is the one the runner knows", rpc.SANDBOX_STARTS == STARTS)
    rpc.SANDBOX_HOOK = hook
    through_a_turn()
    trust()
    the_mirror()
    print("\nTESTS %d passed %d failed" % (PASSES[0], len(FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    import shutil
    try:
        rc = main()
    finally:
        shutil.rmtree(B01.HOME, ignore_errors=True)
    sys.exit(rc)
