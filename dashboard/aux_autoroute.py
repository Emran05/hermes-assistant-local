# aux_autoroute.py — deterministic "should this turn ALSO go to Claude?" router
#
# Problem it fixes (2026-08-18): the two-brain design left the escalation
# decision to the local model via the think-with-claude skill — which it never
# used (bridge log: 4 calls, all 07-06). Only the manual "Escalate to Claude"
# button ever routed. This module makes the routing decision in code, per chat
# turn, so hard questions reliably get Claude's answer while routine ones stay
# local and free.
#
# exec'd into server.py's globals by the aux loader (sorted BEFORE
# aux_claudebridge.py, so `claude_think` is looked up at CALL time via
# globals()). It wraps two server.py globals — `_new_job` (so the job dict can
# hold `done` open while Claude thinks) and `_chat_worker` (runs the local turn,
# then decides + routes) — and adds routes:
#   GET  /api/claude/autoroute            {mode, min_score, stats}
#   POST /api/claude/autoroute {mode}     "auto" | "suggest" | "off"
#   POST /api/claude/autoroute/score {q}  dry-run the scorer (debug)
#   GET  /api/claude/autoroute/job?job=   {deep} — the UI polls this after the
#        local turn is done while deep.state == "thinking"
# /api/chat/poll also carries `deep` (state thinking|done|suggest, text, model,
# ms, reason); the UI (index.html streamJob → window.hermesDeep in aux_agent.js)
# renders it as the same deep-card the manual button uses; the answer is
# persisted as a bot message with `deep:{...}` so history shows it.
#
# Decision = a transparent score over the USER's message (never the preamble):
#   +3  explicit ask ("think hard/deeply", "ask claude", "escalate", "second opinion")
#   +1  each judgment cue (should I / worth it / compare / tradeoffs / recommend /
#       decide / strategy / plan for / why does / design / risk / evaluate …), max 3
#   +1  long question (>= 25 words)   +0.5 ends with "?"
#   -1  each mechanical cue (summarize / translate / list / convert / weather /
#       remind / open / run / count / search for / what time …)
#   -2  very short (< 6 words)         -3  looks like a command/tool ask ("run", "open")
# route when score >= min_score (default 2.5). Depth: "deep" only on an explicit
# "think hard/deeply" ask, else "quick" (Sonnet). Every routed turn logs its
# reason (bridge log has the call; the chat message carries the reason).
#
# Modes: auto (route + answer inline) · suggest (just flag: UI highlights the
# escalate button with the reason) · off. Stored in settings.json → auto_route.
# The GLOBAL master switch (settings.json claude_escalation.enabled, owned by
# aux_claudebridge) overrides all three: off = treat every turn as mode "off".

import re
import sys
import json
import time
import threading

# Default mode is "off" (2026-09-10 audit A02, was "auto"): the router already
# short-circuits on the claude_escalation master switch (_ar_before checks
# _ar_escalation_on() before ever scoring or spawning a thread), but that
# switch now defaults to OFF too — so a fresh install with escalation later
# turned on should not ALSO silently start auto-routing every scored turn to
# Claude until the owner opts into that separately. "suggest" would also never
# call claude_think() on its own; "off" is the more conservative pairing with
# the rest of A02's "nothing leaves without an explicit choice" policy.
AR_DEFAULT_MODE = "off"
AR_DEFAULT_MIN = 2.5
AR_MAX_TASK = 4000          # chars of user message passed to Claude
AR_MAX_REPLY = 3000         # chars of the local reply passed as context
# How long Claude's answer waits for the local turn before it is persisted
# (R2-11). hermes_rpc publishes job["turn_deadline"] once the prompt is in —
# TURN_TIMEOUT of agent time plus every second an approval card waited — so
# that is the real ceiling; before it exists the wake + session setup +
# submit can take a few minutes. The grace covers what follows the deadline
# (interrupt, deny-all, persisting the reply).
AR_PRESUBMIT_MAX = 420
AR_WAIT_GRACE = 90

_AR_EXPLICIT = re.compile(
    r"\b(?:think\s+(?:hard|harder|deeply|carefully|it\s+through)|deep\s*(?:think|dive)"
    r"|ask\s+claude|use\s+claude|escalate|second\s+opinion|really\s+think|reason\s+(?:carefully|deeply)"
    r"|go\s+deep(?:er)?|thorough(?:ly)?\s+analy)", re.I)
# Deep (Opus, 600 s) only on an explicit ask. A bare "opus" used to count, so
# any message mentioning e.g. "magnum opus" took the Opus path (2026-10-08 P3).
_AR_DEEP = re.compile(r"\b(?:think\s+(?:hard|harder|deeply)|deep\s*(?:think|dive)|go\s+deep)\b", re.I)
# Text inside a third-party data fence (dashboard/untrusted.py block(), the
# needs-you draft fence) was written by someone else: it is never scored and
# never sent to Claude (2026-10-21 audit C37).
_AR_FENCE = re.compile(r"<<<(?:BEGIN |MESSAGE FROM )[^\n]*>>>.*?<<<END[^\n]*?>>>", re.S)
_AR_JUDGMENT = re.compile(
    r"\b(?:should\s+(?:i|we)|would\s+you|is\s+it\s+worth|worth\s+it|which\s+(?:is|one|should)|better"
    r"|compare|comparison|versus|\bvs\.?\b|trade-?offs?|pros?\s+and\s+cons?|recommend\w*|advice|advise"
    r"|decide|decision|strategy|strateg\w+|plan\s+for|roadmap|why\s+(?:does|is|do|are|did|would|can't|isn't)"
    r"|how\s+should|how\s+would|design|architect\w*|risk\w*|evaluate|assess|analy[sz]e|weigh|opportunit\w+"
    r"|implications?|consequences?|reason\s+about|think\s+about|what\s+do\s+you\s+think|opinion|argue|argument"
    r"|explain\s+why|root\s+cause|diagnos\w+|priorit\w+|worth\s+(?:doing|pursuing|building)|feasib\w+"
    r"|negotiat\w+|career|relationship|cofounder|investor|hire|hiring|pricing|business\s+model)\b", re.I)
_AR_MECHANICAL = re.compile(
    r"\b(?:summari[sz]e|tl;?dr|translate|list\s+(?:the|all|my)|convert|format|reformat|rename|typo|proofread"
    r"|what\s+time|what's\s+the\s+time|weather|forecast|remind\s+me|set\s+a\s+(?:timer|reminder|alarm)"
    r"|open\s+(?:the|my|a)|launch|run\s+(?:the|this|a|my)|execute|kill|restart|count\s+(?:the|how)|how\s+many\s+files"
    r"|search\s+(?:for|the\s+web)|look\s+up|google|find\s+(?:me\s+)?(?:the|a)|show\s+me|read\s+(?:the|this|my)\s+file"
    r"|copy|paste|download|install|update\s+(?:the|my)|check\s+(?:the|my|if)|status\s+of|what\s+is\s+the\s+capital"
    r"|define|definition\s+of|spell|calculate|compute|sum\s+of|hello|hi\b|thanks|thank\s+you)\b", re.I)
_AR_COMMANDISH = re.compile(r"^\s*(?:run|open|launch|kill|restart|install|download|copy|move|delete|remove|start|stop|show|list|find|search|read|cat|ls|cd|git|npm|pip|curl)\b", re.I)


def ar_score(text):
    """Return (score, reasons[]) — transparent, deterministic."""
    t = (text or "").strip()
    if not t:
        return 0.0, ["empty"]
    words = len(t.split())
    score, why = 0.0, []
    if _AR_EXPLICIT.search(t):
        score += 3; why.append("explicit ask")
    j = len(set(m.group(0).lower() for m in _AR_JUDGMENT.finditer(t)))
    if j:
        add = min(3, j); score += add; why.append("judgment cues×%d" % j)
    if words >= 25:
        score += 1; why.append("long")
    if t.rstrip().endswith("?"):
        score += 0.5; why.append("question")
    m = len(set(x.group(0).lower() for x in _AR_MECHANICAL.finditer(t)))
    if m:
        score -= m; why.append("mechanical×%d" % m)
    if words < 6:
        score -= 2; why.append("very short")
    if _AR_COMMANDISH.match(t):
        score -= 3; why.append("command-like")
    return round(score, 1), why


def _ar_escalation_on():
    """The Claude master switch (aux_claudebridge.claude_escalation_enabled).
    Looked up through globals() at CALL time because aux_autoroute sorts BEFORE
    aux_claudebridge in the aux loader, so the name does not exist yet at exec
    time.

    FAILS CLOSED (2026-09-10 audit A02, was fail-open): a missing helper
    (bridge module absent or not loaded yet) or any exception evaluating it
    means "we don't know that escalation is on", and the router must never
    treat "don't know" as permission to spend the Max plan. claude_think()
    itself now defaults closed too (CB_ESC_DEFAULT = False), so this no longer
    needs to defer to it for the safe answer — it gives the safe answer
    directly."""
    fn = globals().get("claude_escalation_enabled")
    if not callable(fn):
        return False
    try:
        return bool(fn())
    except Exception:
        return False


def _ar_settings():
    try:
        s = get_settings() or {}
    except Exception:
        s = {}
    cfg = s.get("auto_route") if isinstance(s.get("auto_route"), dict) else {}
    mode = str(cfg.get("mode") or AR_DEFAULT_MODE).lower()
    if mode not in ("auto", "suggest", "off"):
        mode = AR_DEFAULT_MODE
    try:
        mn = float(cfg.get("min_score", AR_DEFAULT_MIN))
    except (TypeError, ValueError):
        mn = AR_DEFAULT_MIN
    return mode, mn


def _ar_set_mode(mode, min_score=None):
    """Persist the routing mode through server.py's settings_update().

    This used to read settings.json and write the whole blob back with NO lock
    at all, so it could silently revert any other module's write (and lose its
    own to theirs) — 2026-09-10 audit A01. settings_update() holds _state_lock
    across the read, the merge and the write, and only `auto_route` is
    touched."""
    mode = str(mode or "").lower()
    if mode not in ("auto", "suggest", "off"):
        return False

    def _apply(s):
        cfg = s.get("auto_route") if isinstance(s.get("auto_route"), dict) else {}
        cfg["mode"] = mode
        if min_score is not None:
            try:
                cfg["min_score"] = float(min_score)
            except (TypeError, ValueError):
                pass
        s["auto_route"] = cfg

    settings_update(_apply)                                        # noqa: F821
    return True


_AR_STATS = {"turns": 0, "routed": 0, "suggested": 0, "refused": 0, "failed": 0,
             "last": None}
_AR_LOCK = threading.Lock()

_ar_orig_worker = _chat_worker


def _ar_last_user(session):
    """The conversation's last user message (the one this turn answers)."""
    try:
        for m in reversed(load_chat(session).get("messages") or []):
            if isinstance(m, dict) and m.get("role") == "user":
                return m
    except Exception:
        pass
    return {}


def _ar_last_user_text(session):
    return _ar_last_user(session).get("text") or ""


def _ar_persist(session, entry, after_id=None):
    """Append Claude's answer — or, when the local turn never finished, put it
    right after the user message it answers (`after_id`, the message's stable
    id), so it never lands after some LATER reply (R2-11)."""
    def _apply(chat):
        msgs = chat["messages"]
        if after_id:
            for i, m in enumerate(msgs):
                if isinstance(m, dict) and m.get("id") == after_id:
                    msgs.insert(i + 1, entry)
                    return
        msgs.append(entry)

    try:
        # save_chat_update mutates inside the lock. The old load/append/save
        # pair raced the local worker's own reply on the very same
        # conversation — both saw N messages, both wrote N+1, and whichever
        # landed second erased the other (2026-09-10 audit A03).
        save_chat_update(session, _apply)                       # noqa: F821
    except Exception as e:
        print("[aux_autoroute] persist failed: %r" % e, file=sys.stderr)


def _ar_wait_local(job):
    """Block until the local turn is done (its reply persisted — `done` is set
    only after that), it has left CHAT_JOBS, or it is past its OWN ceiling.
    Returns whether it finished.

    This used to be a flat 2000 × 0.3 s (10 min), but a turn may run 600 s of
    agent time plus up to 290 s per approval card, so a long turn had Claude's
    answer persisted BEFORE the local reply and the history order broke."""
    t0 = job.get("ts") if isinstance(job.get("ts"), (int, float)) else time.time()
    while not job.get("done"):
        jobs = globals().get("CHAT_JOBS")
        if isinstance(jobs, dict) and job.get("id") and jobs.get(job["id"]) is not job:
            break                       # the job is gone: nothing will finish it
        dl = job.get("turn_deadline")
        ceiling = dl if isinstance(dl, (int, float)) else t0 + AR_PRESUBMIT_MAX
        if time.time() > ceiling + AR_WAIT_GRACE:
            break
        time.sleep(0.3)
    return bool(job.get("done"))


def _ar_think_thread(job, session, q, depth, reason, score, after_id=None):
    """Runs IN PARALLEL with the local turn (Sonnet quick ≈ 5-8s, so the deep
    answer usually lands about when the local reply does). Persists AFTER the
    local turn is done so the chat history keeps user → local → Claude order;
    if the local turn never finishes, right after the user message instead."""
    think = globals().get("claude_think")
    t0 = time.time()
    try:
        task = (q[:AR_MAX_TASK] +
                "\n\n(Answer this properly and concretely — reason it through, name the "
                "considerations and give a best-reasoned recommendation. A smaller local "
                "assistant is answering in parallel; you are the deeper second brain.)")
        res = think(task, user_context="", depth=depth) if callable(think) else \
            {"ok": False, "error": "bridge unavailable"}
    except Exception as e:
        res = {"ok": False, "error": (globals().get("_fail_why") or (lambda _e: "not available"))(e),
               "detail": ("%s: %s" % (type(e).__name__, e))[:200]}
    ms = int((time.time() - t0) * 1000)
    # wait for the local turn (up to its real ceiling) so the order is sane
    finished = _ar_wait_local(job)
    if job.get("stop_requested"):
        # The owner stopped this turn: Claude's parallel answer is dropped,
        # never persisted (the `claude -p` call itself ran to its end).
        job["deep"] = {"state": "done", "ok": False, "reason": reason, "score": score,
                       "depth": depth, "stopped": True,
                       "error": "You stopped this turn, so Claude's answer was not kept."}
        return
    if res.get("ok") and (res.get("text") or "").strip():
        entry = {"state": "done", "ok": True, "text": res["text"], "model": res.get("model"),
                 "ms": res.get("ms") or ms, "reason": reason, "score": score,
                 "depth": depth, "ts": time.time(), "auto": True}
        job["deep"] = entry
        _ar_persist(session, {"role": "bot", "text": res["text"], "ts": entry["ts"],
                              "deep": {k: entry[k] for k in ("model", "ms", "reason", "score", "depth", "auto")}},
                    after_id=None if finished else after_id)
        with _AR_LOCK:
            _AR_STATS["routed"] += 1
            _AR_STATS["last"] = {"ts": entry["ts"], "reason": reason, "model": entry["model"], "ms": entry["ms"]}
    else:
        job["deep"] = {"state": "done", "ok": False, "reason": reason, "score": score, "depth": depth,
                       "refused": bool(res.get("refused")),
                       "error": (res.get("text") if res.get("refused") else res.get("error")) or "Claude unavailable"}
        with _AR_LOCK:
            _AR_STATS["refused" if res.get("refused") else "failed"] += 1
        print("[aux_autoroute] route failed (%s): %s" % (
            reason, str(res.get("detail") or job["deep"]["error"])[:200]), file=sys.stderr)


def _ar_before(job, session):
    """Decide from the user's question and (maybe) start Claude in parallel."""
    mode, min_score = _ar_settings()
    # Master switch OFF behaves EXACTLY like mode "off", and is checked here
    # rather than only at the choke point so a disabled bridge costs nothing:
    # no scoring, no thread spawn, and — critically — no job["deep"] =
    # {"state": "thinking"} that would make the UI render a deep-card spinner
    # for an answer that can never arrive. The stored auto_route.mode is NOT
    # touched: flipping escalation back on must restore the user's routing mode
    # exactly as they left it.
    if mode == "off" or not _ar_escalation_on():
        return
    # A job that quotes third-party text (a needs-you draft) is never routed,
    # whatever its wording scores (C37): a stranger must not be able to choose
    # whether, or how hard, their message is uploaded to Claude.
    if job.get("no_escalate"):
        return
    last = _ar_last_user(session)
    q = _AR_FENCE.sub(" ", last.get("text") or "")
    score, why = ar_score(q)
    with _AR_LOCK:
        _AR_STATS["turns"] += 1
    if score < min_score:
        return
    reason = "score %.1f: %s" % (score, ", ".join(why))
    if mode == "suggest":
        job["deep"] = {"state": "suggest", "reason": reason, "score": score}
        with _AR_LOCK:
            _AR_STATS["suggested"] += 1
        return
    if not callable(globals().get("claude_think")):
        return
    depth = "deep" if _AR_DEEP.search(q) else "quick"
    job["deep"] = {"state": "thinking", "reason": reason, "score": score, "depth": depth}
    threading.Thread(target=_ar_think_thread,
                     args=(job, session, q, depth, reason, score, last.get("id")),
                     daemon=True).start()


def _chat_worker(job, session, prompt):
    try:
        _ar_before(job, session)
    except Exception as e:                            # never break a turn
        print("[aux_autoroute] before-hook failed: %r" % e, file=sys.stderr)
    _ar_orig_worker(job, session, prompt)


# --------------------------------------------------------------------------
# routes
# --------------------------------------------------------------------------
def _ar_get(ctx):
    mode, mn = _ar_settings()
    with _AR_LOCK:
        st = dict(_AR_STATS)
    # claude_escalation rides along so a UI that already polls this endpoint can
    # render the master switch without a second request (the authoritative
    # read/write pair is GET/POST /api/claude/escalate in aux_claudebridge).
    return {"ok": True, "mode": mode, "min_score": mn, "stats": st,
            "claude_escalation": _ar_escalation_on()}


def _ar_post(ctx):
    b = ctx.body or {}
    if not _ar_set_mode(b.get("mode"), b.get("min_score")):
        return ({"ok": False, "error": "mode must be auto|suggest|off"}, 400)
    mode, mn = _ar_settings()
    return {"ok": True, "mode": mode, "min_score": mn}


def _ar_score_route(ctx):
    b = ctx.body or {}
    q = b.get("q") if isinstance(b.get("q"), str) else ""
    score, why = ar_score(q)
    mode, mn = _ar_settings()
    return {"ok": True, "score": score, "reasons": why, "routes": score >= mn,
            "depth": "deep" if _AR_DEEP.search(q or "") else "quick", "mode": mode, "min_score": mn}


def _ar_job(ctx):
    jid = (ctx.query.get("job") or [""])[0] if isinstance(ctx.query.get("job"), list) else (ctx.query.get("job") or "")
    job = CHAT_JOBS.get(jid)
    if not job:
        return ({"ok": False, "gone": True}, 404)
    return {"ok": True, "deep": job.get("deep"), "done": bool(job.get("done"))}


register_get("/api/claude/autoroute/job", _ar_job)
register_get("/api/claude/autoroute", _ar_get)
register_post("/api/claude/autoroute", _ar_post)
register_post("/api/claude/autoroute/score", _ar_score_route)
