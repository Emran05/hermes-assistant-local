#!/usr/bin/env python3
"""The Vitals payload (GET /api/metrics), Settings round of 2026-12-21.

  * RAM carries the ceilings the dashboard really acts on (MLX_SOFT_GB /
    MLX_HARD_GB, looked up at call time), not a 6 or 20 GB target picked from
    the model's name, which drew a 27B holding its weights as a red dot. The
    agent's mirror-check skill reads that limit under its two old names, so its
    RAM check still runs.
  * "last 24h" means the last 24 hours: it used to be whatever the in-process
    rings held, which was empty after every dashboard restart and reached back
    days on a quiet Mac. A record that is in a ring and in its daily file is
    counted once (7 days used to count it twice).
  * Approvals are counted over the whole log, as the card's "all time" says.

Execs the REAL dashboard/aux_metrics.py with the server globals it uses stubbed.
"""
import contextlib
import io
import json
import os
import sys
import tempfile
import threading
import time
import traceback

_HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get("HERMES_REPO") or os.path.dirname(
    os.path.dirname(os.path.dirname(_HERE)))
SRC = os.path.join(REPO, "dashboard", "aux_metrics.py")
HOME = tempfile.mkdtemp(prefix="hermes-setsys-")
DATA = os.path.join(HOME, ".hermes", "dashboard")
os.makedirs(DATA)

FAILS = []
PASSES = [0]


def check(name, cond, extra=""):
    if cond:
        PASSES[0] += 1
        print("  ok   %s" % name)
    else:
        FAILS.append(name)
        print("  FAIL %s %s" % (name, extra))


def load(**extra):
    def read_json(path, default):
        try:
            with open(path) as f:
                return json.load(f)
        except Exception:
            return default

    ns = {"__name__": "aux_metrics_under_test", "HOME": HOME, "HERE": REPO,
          "DATA": DATA, "read_json": read_json, "write_json": lambda p, o: None,
          "_cached": lambda key, ttl, fn: fn(), "_widget_cache": {},
          "_state_lock": threading.Lock(), "CHAT_JOBS": {},
          "_jobs_lock": threading.Lock(), "agent_paused": lambda: False,
          "active_model": lambda: "test-model", "model_online": lambda: False,
          "_mlx_footprint_gb": lambda: None,
          "register_get": lambda *a: None, "register_post": lambda *a: None,
          "_metrics_thread_started": True, "_met_wrapped": True}
    exec(compile(open(SRC, encoding="utf-8").read(), SRC, "exec"), ns)
    ns.update(extra)
    return ns


class Ctx:
    def __init__(self, days):
        self.days = str(days)

    def q1(self, key, default=""):
        return self.days if key == "days" else default


def write(ns, recs):
    """Put records in the daily files their own timestamps name."""
    os.makedirs(ns["MET_DIR"], exist_ok=True)
    for r in recs:
        d = time.localtime(r["ts"])
        p = os.path.join(ns["MET_DIR"], "metrics-%04d-%02d-%02d.jsonl"
                         % (d.tm_year, d.tm_mon, d.tm_mday))
        with open(p, "a") as f:
            f.write(json.dumps(r) + "\n")


def main():
    ns = load(MLX_SOFT_GB=50, MLX_HARD_GB=56)
    now = time.time()

    def pay(days):
        out = ns["metrics_payload"](Ctx(days))
        return out[0] if isinstance(out, tuple) else out

    ram = pay(1)["ram"]
    check("RAM carries the dashboard's own ceilings",
          ram.get("limit_gb") == 50 and ram.get("restart_gb") == 56, ram)
    tg = pay(1)["targets"]
    check("the RAM target is that limit too, whatever the model",
          [tg.get(k) for k in tg if "idle" in k] == [50, 50], tg)
    skill = {"__name__": "vitals_snapshot_under_test"}
    with open(os.path.join(REPO, "skills-snapshot", "autonomous-ai-agents", "mirror-check",
                           "scripts", "vitals_snapshot.py"), encoding="utf-8") as f:
        exec(compile(f.read(), "vitals_snapshot.py", "exec"), skill)

    def breaches(gb, model):
        p = pay(1)
        p["ram"]["idle_gb_p95"], p["model"]["active"] = gb, model
        skill["fetch_json"] = lambda path: json.loads(json.dumps(p)) if "metrics" in path else {}
        out, argv = io.StringIO(), sys.argv
        sys.argv = ["vitals_snapshot.py"]
        try:
            with contextlib.redirect_stdout(out):
                skill["main"]()
        finally:
            sys.argv = argv
        return json.loads(out.getvalue())["breaches"]

    for model in ("mlx-community/Qwen3.8-27B-4bit", "mlx-community/Qwen3.6-35B-A3B-4bit"):
        check("mirror-check: idle RAM over the limit is a breach (%s)" % model,
              breaches(57, model) == ["ram_idle_p95 57.0GB > target 50GB"], breaches(57, model))
        check("mirror-check: ...and a model holding its weights is not", breaches(26, model) == [], breaches(26, model))
    ns["MLX_SOFT_GB"] = 23
    check("...read when asked, not when the file loaded", pay(1)["ram"].get("limit_gb") == 23)

    # the daily files, as an earlier process left them; the rings are empty
    turn = lambda ago: {"kind": "turn", "ts": round(now - ago, 3), "ok": True,  # noqa: E731
                        "ttft_ms": 900, "ttft_clean": True, "turn_ms": 4000}
    write(ns, [turn(600), turn(20 * 3600), turn(30 * 3600), turn(6 * 86400), turn(8 * 86400)])
    check("a restart does not empty the last 24h", pay(1)["turns"]["n"] == 2, pay(1)["turns"])
    check("7 days reach back seven days and no further", pay(7)["turns"]["n"] == 4, pay(7)["turns"])

    # a record in a ring and in its file is one record; one only in a ring counts
    both, only, old = turn(300), turn(60), turn(3 * 86400)
    write(ns, [both])
    ns["MET_RINGS"]["turn"].extend([dict(old), dict(both), dict(only)])
    check("a turn in the ring and on disk is counted once", pay(7)["turns"]["n"] == 7, pay(7)["turns"])
    check("a ring that spans days does not widen the last 24h", pay(1)["turns"]["n"] == 4, pay(1)["turns"])

    ns["_cached"] = (lambda c: lambda key, ttl, fn: c.setdefault(key, fn()))({})
    a, b = pay(7)["turns"]["n"], pay(7)["turns"]["n"]
    check("the memoized files are not grown by a read", a == b == 7, (a, b))
    write(ns, [{"kind": "model_load", "ts": round(now - 90000, 3), "ms": 1000, "trigger": "wake"}])
    ns["MET_RINGS"]["model_load"].append({"kind": "model_load", "ts": round(now - 50, 3), "ms": 2000, "trigger": "wake"})
    ns["_cached"] = lambda key, ttl, fn: fn()
    check("the last model load is the newest one", (pay(7)["model"]["last_load"] or {}).get("ms") == 2000, pay(7)["model"])

    # one decision, then far more lines than the old 5000-line tail
    ns["PERM_LOG"] = os.path.join(DATA, "permissions-log.jsonl")
    with open(ns["PERM_LOG"], "w") as f:
        f.write(json.dumps({"action": "asked"}) + "\n" + json.dumps({"action": "user-approve"}) + "\n")
        f.write("torn {\n")
        for _ in range(6000):
            f.write(json.dumps({"action": "policy-change"}) + "\n")
    ap = pay(1)["approvals"]
    check("approvals are counted over the whole log", ap["requested"] == 1 and ap["approved"] == 1, ap)


try:
    main()
except Exception:
    traceback.print_exc()
    FAILS.append("crashed")
print("TESTS %d passed %d failed" % (PASSES[0], len(FAILS)))
sys.exit(1 if FAILS else 0)
