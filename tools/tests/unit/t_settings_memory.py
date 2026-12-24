#!/usr/bin/env python3
"""Settings re-audit 2026-12-21, key "memory" (memory-10): a fact that is on
disk is never answered with "not saved".

Before: the save and create routes write the memory file first and the
provenance index (memory-meta.json) after it. An index that could not be read
made the route answer 500, so the card said "Not saved" of a fact that was
stored, and a second press met a conflict with the owner's own text.

Execs the REAL aux_memory.py with server.py's REAL store helpers against a
throwaway HOME.

Run:  python3 t_settings_memory.py
"""
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import types

_HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get("HERMES_REPO") or os.path.dirname(
    os.path.dirname(os.path.dirname(_HERE)))
FAILS = []
PASSES = [0]


def check(name, cond, extra=""):
    if cond:
        PASSES[0] += 1
        print("  ok   %s" % name)
    else:
        FAILS.append(name)
        print("  FAIL %s  <- %r" % (name, extra))


sys.path.insert(0, os.path.join(os.path.dirname(_HERE), "lib"))
import server_real                          # noqa: E402

HOME = tempfile.mkdtemp(prefix="hermes-setmem-")
MEM = os.path.join(HOME, ".hermes", "memories")
os.makedirs(MEM)
os.makedirs(os.path.join(HOME, ".hermes", "dashboard"))
try:
    posts = {}
    g = {"__name__": "aux_memory_settings", "json": json, "os": os, "sys": sys,
         "time": time, "threading": threading, "HOME": HOME,
         "HERE": os.path.join(REPO, "dashboard"),
         "_state_lock": threading.Lock(), "_widget_cache": {},
         "register_get": lambda *a, **k: None,
         "register_post": lambda path, fn, *a, **k: posts.__setitem__(path, fn)}
    server_real.server_functions(("read_json", "write_json", "read_json_for_update",
                                  "_json_unparsable", "_quarantine_corrupt"), g)
    exec(compile(open(os.path.join(REPO, "dashboard", "aux_memory.py"),
                      encoding="utf-8").read(), "aux_memory.py", "exec"), g)

    def post(path, body):
        out = posts[path](types.SimpleNamespace(body=body))
        return out if isinstance(out, tuple) else (out, 200)

    def text(name):
        p = os.path.join(MEM, name)
        return open(p, encoding="utf-8").read() if os.path.isfile(p) else None

    META = g["MEM_META"]
    obj, st = post("/api/memory/create", {"name": "USER.md", "entries": ["likes tea"]})
    check("a core file is created from its entries", st == 200 and obj.get("ok")
          and text("USER.md") == "likes tea", (obj, st))
    ops = json.load(open(META))["files"]["USER.md"]["ops"]
    check("a healthy index still records the write", [o["op"] for o in ops] == ["create"], ops)

    real = g["_mem_meta_edit"]

    def broken(_mutate):
        raise PermissionError(13, "Permission denied")

    g["_mem_meta_edit"] = broken
    tag = g["_mem_etag"](b"likes tea")
    obj, st = post("/api/memory/save", {"name": "USER.md", "base_etag": tag,
                                        "entries": ["likes tea", "bakes bread"]})
    check("THE FIX: a save that reached the disk answers ok while the index is unreadable",
          st == 200 and obj.get("ok") is True, (obj, st))
    check("...and the fact is there", text("USER.md") == "likes tea\n§\nbakes bread", text("USER.md"))
    obj, st = post("/api/memory/create", {"name": "notes.md", "content": "hello"})
    check("THE FIX: so does a create", st == 200 and obj.get("ok") is True
          and text("notes.md") == "hello", (obj, st))
    g["_mem_meta_edit"] = real

    # what really was not stored keeps its refusal
    write = g["_mem_atomic_write"]

    def full(*_a, **_k):
        raise OSError(28, "No space left on device")

    g["_mem_atomic_write"] = full
    tag = g["_mem_etag"](text("USER.md").encode("utf-8"))
    obj, st = post("/api/memory/save", {"name": "USER.md", "base_etag": tag, "entries": ["x"]})
    check("a write that failed is still a 500, the file as it was", st == 500 and obj.get("ok") is False
          and text("USER.md") == "likes tea\n§\nbakes bread", (obj, st))
    g["_mem_atomic_write"] = write
    obj, st = post("/api/memory/save", {"name": "USER.md", "base_etag": tag, "entries": ["x"]})
    check("...and the next save goes through and is recorded", st == 200
          and json.load(open(META))["files"]["USER.md"]["ops"][-1]["op"] == "save", (obj, st))
finally:
    shutil.rmtree(HOME, ignore_errors=True)

print("\nTESTS %d passed %d failed" % (PASSES[0], len(FAILS)))
sys.exit(1 if FAILS else 0)
