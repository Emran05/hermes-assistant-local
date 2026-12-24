#!/usr/bin/env python3
"""t_messages_live_read.py — the app reads the LIVE Messages database (E26, C89).

MessagesSync (app/main.swift) used to copy all of chat.db to a temp file every
minute. Now it opens the file itself, read-only.

The REAL class is lifted out of main.swift (see _dictation_swift.py) and pointed
at throwaway homes made here, with invented rows; what it would POST is kept
instead. It never sees the owner's Messages folder and nothing is sent.

    python3 t_messages_live_read.py
"""
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _dictation_swift as SW  # noqa: E402

PASS = FAIL = 0


def check(name, ok, detail=""):
    global PASS, FAIL
    if ok:
        PASS += 1
        print("  ok   " + name)
    else:
        FAIL += 1
        print("  FAIL %s  %s" % (name, str(detail)[-900:]))


src = SW.read_source(os.path.join(SW.REPO, "app", "main.swift"))
piece = SW.extract(src, "final class MessagesSync {") or ""
check("no copy is made: no backup, no temp folder, no file removed",
      piece and not any(w in piece for w in ("sqlite3_backup", "NSTemporaryDirectory", "unlink(", "sqlite3_open(")))
# (a history of 400,000 messages makes the sort by chat spill to a file without it)
check("a large sort stays in memory", "PRAGMA temp_store=MEMORY" in piece)

APPLE = 978307200
NOW = time.time()


def ns(ts):
    return int((ts - APPLE) * 1e9)


def blob(text):                     # what a modern row holds instead of text
    b = text.encode()
    ln = bytes([len(b)]) if len(b) < 0x81 else b"\x81" + len(b).to_bytes(2, "little")
    return b"\x04\x0bstreamtyped\x81\xe8\x03\x84\x01@\x84\x84\x84\x08NSString\x01\x94\x84\x01+" + ln + b + b"\x86\x84"


SCHEMA = """
CREATE TABLE chat (ROWID INTEGER PRIMARY KEY, chat_identifier TEXT, display_name TEXT, style INTEGER);
CREATE TABLE handle (ROWID INTEGER PRIMARY KEY, id TEXT);
CREATE TABLE message (ROWID INTEGER PRIMARY KEY, text TEXT, attributedBody BLOB, is_from_me INTEGER, date INTEGER,
  cache_has_attachments INTEGER, associated_message_type INTEGER, handle_id INTEGER, is_read INTEGER, service TEXT);
CREATE TABLE chat_message_join (chat_id INTEGER, message_id INTEGER, PRIMARY KEY (chat_id, message_id));
CREATE INDEX cmj_message ON chat_message_join (message_id, chat_id);
CREATE TABLE chat_handle_join (chat_id INTEGER, handle_id INTEGER);
"""


def add(con, chat, text, ts, body=None, me=0, att=0, tap=0, handle=1, read=1, service="iMessage"):
    mid = con.execute("INSERT INTO message (text, attributedBody, is_from_me, date, cache_has_attachments,"
                      " associated_message_type, handle_id, is_read, service) VALUES (?,?,?,?,?,?,?,?,?)",
                      (text, body, me, ns(ts), att, tap, handle, read, service)).lastrowid
    con.execute("INSERT INTO chat_message_join VALUES (?,?)", (chat, mid))


TMP = tempfile.mkdtemp(prefix="t-msg-live-")


def folder(name):
    d = os.path.join(TMP, name, "Library", "Messages")
    os.makedirs(d)
    os.makedirs(os.path.join(TMP, name, ".hermes", "dashboard"))
    with open(os.path.join(TMP, name, ".hermes", "dashboard", "messages-token"), "w") as f:
        f.write("tok-%s\n" % name)
    return d


def new_db(name, wal=True, fill=True):
    con = sqlite3.connect(os.path.join(folder(name), "chat.db"), isolation_level=None, check_same_thread=False)
    if wal:
        assert con.execute("PRAGMA journal_mode=WAL").fetchone() == ("wal",)
    con.executescript(SCHEMA)
    if fill:
        con.execute("BEGIN")
        for i, h in enumerate(("+15550100", "ana@example.com", "+15550102"), 1):
            con.execute("INSERT INTO handle VALUES (?,?)", (i, h))
        con.execute("INSERT INTO chat VALUES (1,'+15550100','',45), (2,'chat77','  Rowing ',43), (3,'+15550102','',45),"
                    " (4,'','',45)")
        con.execute("INSERT INTO chat_handle_join VALUES (1,1),(2,1),(2,2),(3,3)")
        add(con, 1, "old", NOW - 3 * 86400)
        add(con, 1, None, NOW - 90, body=blob("See you at 8"), read=0)
        add(con, 2, "plain", NOW - 200, handle=2, read=0)
        add(con, 2, "", NOW - 60, body=blob("L" * 260), handle=2, read=0, service="SMS")
        add(con, 3, None, NOW - 400, att=1, me=1, handle=0)
        add(con, 4, None, NOW - 500, tap=2000, handle=0)
        con.execute("COMMIT")
    return con


def names(d):
    return {n: open(os.path.join(d, n), "rb").read() for n in sorted(os.listdir(d)) if not n.endswith("-shm")}


def mdir(name):
    return os.path.join(TMP, name, "Library", "Messages")


def files(name):
    return sorted(os.listdir(mdir(name)))


if not SW.available():
    print("  SKIP swiftc is not installed (the app is macOS-only)")
else:
    keep = [new_db("open")]                                     # Messages is running: -wal and -shm are there
    new_db("rest").close()                                      # it is not: chat.db alone
    new_db("locked-folder").close()
    os.chmod(os.path.join(mdir("locked-folder"), "chat.db"), 0o400)
    for name in ("copy-ro", "no-shm", "no-shm-ro"):             # rows that are only in the -wal
        shutil.copytree(mdir("open"), folder(name), dirs_exist_ok=True)
        if "shm" in name:
            os.unlink(os.path.join(mdir(name), "chat.db-shm"))
    keep.append(new_db("rollback", wal=False))                  # held by a writer for longer than anyone waits
    keep[-1].execute("BEGIN EXCLUSIVE")
    with open(os.path.join(folder("garbage"), "chat.db"), "wb") as f:
        f.write(b"not a database " * 400)
    folder("absent")
    new_db("touched").close()
    for name in ("locked-folder", "copy-ro", "no-shm-ro"):
        os.chmod(mdir(name), 0o500)
    was = {n: names(mdir(n)) for n in ("rest", "locked-folder", "copy-ro")}

    # Messages at work: every transaction adds one unread message, the text its number in that chat.
    live = new_db("live", fill=False)
    live.execute("PRAGMA busy_timeout=0")                       # one wait for the reader would raise here
    for c in range(1, 6):
        live.execute("INSERT INTO chat VALUES (?,?,'',45)", (c, "+1555010%d" % c))
    state = {"stop": False, "sent": 0, "error": None}

    def writer():
        try:
            n = 0
            while not state["stop"]:
                n += 1
                live.execute("BEGIN IMMEDIATE")
                add(live, n % 5 + 1, str(n // 5 + (n % 5 > 0)), time.time(), read=0)
                live.execute("COMMIT")
                state["sent"] = n
                if n % 200 == 0:
                    live.execute("PRAGMA wal_checkpoint(PASSIVE)")
                time.sleep(0.0005)
        except Exception as e:  # noqa: BLE001
            state["error"] = repr(e)

    def toucher():                                              # as if it were written to
        while not state["stop"]:
            os.utime(os.path.join(mdir("touched"), "chat.db"))

    th = threading.Thread(target=writer, daemon=True)
    th.start()
    threading.Thread(target=toucher, daemon=True).start()

    real = "URLSession.shared.dataTask(with: req).resume()"
    test = piece.replace("NSHomeDirectory()", "home").replace(real, "posted.append(req.httpBody!)")
    safe = piece.count(real) == 1 and "URLSession" not in test and "NSHome" not in test
    check("the class under test reaches neither the real home nor the network", safe)
    out = ""
    if safe:
        head = r'''
import SQLite3
var home = "", posted: [Data] = []
extension MessagesSync { func tick() { sync() } }
'''
        main = r'''
let root = "%s"
setenv("TMPDIR", root + "/tmp", 1); setenv("SQLITE_TMPDIR", root + "/tmp", 1)
func run(_ name: String, _ times: Int = 1) {
    home = root + "/" + name; posted = []
    let s = MessagesSync(), t0 = Date()
    for _ in 0..<times { s.tick() }
    let took = Date().timeIntervalSince(t0)
    let all = posted.map { try! JSONSerialization.jsonObject(with: $0) }
    let line = try! JSONSerialization.data(withJSONObject: ["name": name, "took": took, "posted": all], options: [])
    print("ROW " + String(decoding: line, as: UTF8.self))
}
for n in ["open", "rest", "locked-folder", "copy-ro", "no-shm", "no-shm-ro", "rollback", "garbage", "absent"] { run(n) }
run("live", 300)
run("touched", 40)
''' % TMP
        os.makedirs(os.path.join(TMP, "tmp"))
        stamp = os.stat(os.path.join(TMP, "tmp")).st_mtime_ns
        p, f, out = SW.run([head, test], main)
        if f:
            check("the harness runs", False, out)
        check("nothing was ever put in the temp folder", os.stat(os.path.join(TMP, "tmp")).st_mtime_ns == stamp)
    state["stop"] = True
    th.join(5)
    rows = {}
    for ln in out.splitlines():
        if ln.startswith("ROW "):
            r = json.loads(ln[4:])
            rows[r["name"]] = r

    def convos(name):
        got = rows.get(name, {}).get("posted") or [{}]
        return got[0].get("conversations")

    if rows:
        c = convos("open")
        want = [
            {"name": "Rowing", "ident": "chat77", "group": True, "participants": 2, "last": "L" * 200, "from_me": False,
             "sender": "ana@example.com", "unread": 2, "attachment": False, "reaction": False, "service": "SMS"},
            {"name": "+15550100", "ident": "+15550100", "group": False, "participants": 1, "last": "See you at 8",
             "from_me": False, "sender": "+15550100", "unread": 1, "attachment": False, "reaction": False,
             "service": "iMessage"},
            {"name": "+15550102", "ident": "+15550102", "group": False, "participants": 1, "last": "Attachment",
             "from_me": True, "sender": "You", "unread": 0, "attachment": True, "reaction": False, "service": "iMessage"},
            {"name": "Unknown", "ident": "", "group": False, "participants": 1, "last": "Reaction", "from_me": False,
             "sender": "", "unread": 0, "attachment": False, "reaction": True, "service": "iMessage"}]
        check("the rows are the ones it always sent, field for field",
              [{k: v for k, v in x.items() if k not in ("ts", "today_count")} for x in c] == want, c)
        check("the time is a unix time", [round(NOW - x["ts"]) for x in c] == [60, 90, 400, 500], c)
        env = rows["open"]["posted"][0]
        check("so is the envelope", sorted(env) == ["conversations", "fda", "generated_at", "host", "token", "totals", "v"]
              and env["fda"] is True and env["token"] == "tok-open" and env["v"] == 1
              and env["totals"] == {"unread": 3, "today": sum(x["today_count"] for x in c)}, env)
        check("chat.db alone, as Messages leaves it when it quits: the same rows", convos("rest") == c, rows["rest"])
        check("...and no -wal or -shm is made beside it", files("rest") == ["chat.db"], files("rest"))
        check("a folder and a file that may not be written: the same rows", convos("locked-folder") == c, rows["locked-folder"])
        check("rows still in the -wal are read there too", convos("copy-ro") == c, rows["copy-ro"])
        check("the files are byte for byte what they were", all(names(mdir(n)) == was[n] for n in was))
        check("a -wal without its -shm: the same rows", convos("no-shm") == c, rows["no-shm"])
        check("...or, where a new one may not be made, nothing: never the old rows alone",
              rows["no-shm-ro"]["posted"] == [], rows["no-shm-ro"])
        check("a database held by a writer: nothing is sent, and it gives up in seconds",
              rows["rollback"]["posted"] == [] and rows["rollback"]["took"] < 10, rows["rollback"])
        check("a damaged file: nothing is sent, so the last good list stands", rows["garbage"]["posted"] == [], rows["garbage"])
        ab = rows["absent"]["posted"]
        check("a file that cannot be opened is reported as Full Disk Access missing, as before",
              len(ab) == 1 and ab[0]["fda"] is False and ab[0]["reason"] == "Full Disk Access needed", ab)
        seen = rows["live"]["posted"]
        torn = [x for pl in seen for x in pl["conversations"]
                if not (x["last"] == str(x["unread"]) and x["today_count"] <= x["unread"])]
        check("300 reads while rows are being added: every one answers", len(seen) == 300, len(seen))
        check("...and each is one moment: the last text is the count in its chat", not torn, torn[:3])
        first, last = seen[0]["totals"]["unread"], seen[-1]["totals"]["unread"]
        check("...and sees the new rows (%d, then %d)" % (first, last), last > first + 50, (first, last))
        check("the writer never had to wait (%d messages written)" % state["sent"], state["error"] is None, state["error"])
        check("the database is whole afterwards", live.execute("PRAGMA integrity_check").fetchone() == ("ok",))
        n = len(rows["touched"]["posted"])
        check("a file read at rest that is written to meanwhile is not sent (%d of 40 were)" % n, n < 40)

for d, _, _ in list(os.walk(TMP)):
    os.chmod(d, 0o700)
shutil.rmtree(TMP, ignore_errors=True)
print()
print("TESTS %d passed %d failed" % (PASS, FAIL))
sys.exit(1 if FAIL else 0)
