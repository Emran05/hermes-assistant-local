#!/usr/bin/env python3
"""The app icon: app/render-icon.swift draws all ten sizes, the smallest in their
simpler drawing; the menu bar and the start screen show the same mark. The pictures
are drawn into a scratch folder and read back; nothing is shown."""
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import zlib

REPO = os.environ.get("HERMES_REPO") or os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
APP = os.path.join(REPO, "app")
P = [0, 0]


def check(name, cond, extra=""):
    P[0 if cond else 1] += 1
    print("  %s %s%s" % ("ok  " if cond else "FAIL", name, "" if cond else "  -- " + str(extra)[:500]))


def read(n):
    with open(os.path.join(APP, n)) as f:
        return f.read()


def body(s):
    m = re.search(r"// MARK-BODY.*\n((?:.*\n)*?)// END MARK-BODY", s)
    return m and m.group(1)


print("1. one mark")
icon, main, build = read("render-icon.swift"), read("main.swift"), read("build-app.sh")
check("main.swift's copy of the mark is render-icon.swift's", body(icon) and body(icon) == body(main))
check("the menu bar shows it, tinted by the system", "b.image = markTemplateImage()" in main and "hermesMark(small: true)" in main and "img.isTemplate = true" in main)
centres = [(float(a), float(b)) for a, b in re.findall(r"\((\d+(?:\.\d+)?), (\d+(?:\.\d+)?), ", body(icon).split("? [")[1].split("]")[0])]
svg = re.search(r"class='logo'><svg viewBox='278 278 468 468'><path d='M([\d.]+) ([\d.]+)A234 234 0 1 1 ([\d.]+) ([\d.]+)A234 234 0 0 0 ([\d.]+) ([\d.]+)A234 234 0 0 1 \1 \2Z'", main)
pts = [float(x) for x in svg.groups()] if svg else []
on = lambda c, x, y: abs(((x - c[0]) ** 2 + (y - c[1]) ** 2) ** .5 - 234) < 0.1
check("the start screen draws the same three circles", len(pts) == 6 and len(centres) == 3 and on(centres[0], *pts[0:2]) and on(centres[0], *pts[2:4])
      and on(centres[1], *pts[2:4]) and on(centres[1], *pts[4:6]) and on(centres[2], *pts[4:6]) and on(centres[2], *pts[0:2]), (centres, pts))
check("no sparkle is left in the app", not re.search(r"spark", icon + main, re.I))
check("build-app.sh takes every size from the drawing, none scaled down", "sips" not in build and 'render-icon.swift" "$ICONSET"' in build and "iconutil -c icns" in build)


def png(path):
    """(width, height, rows of RGBA bytes) of an 8-bit RGBA png"""
    d = open(path, "rb").read()
    i, idat, head = 8, b"", None
    while i < len(d):
        n, kind = struct.unpack(">I4s", d[i:i + 8])
        if kind == b"IHDR":
            head = struct.unpack(">IIBBBBB", d[i + 8:i + 21])
        elif kind == b"IDAT":
            idat += d[i + 8:i + 8 + n]
        i += n + 12
    w, h, depth, colour, _, _, lace = head
    if (depth, colour, lace) != (8, 6, 0):
        raise ValueError(head)
    raw, rows, prev, st = zlib.decompress(idat), [], bytes(w * 4), w * 4
    for y in range(h):
        f, ln = raw[y * (st + 1)], bytearray(raw[y * (st + 1) + 1:(y + 1) * (st + 1)])
        for x in range(st):
            a, b, c = (ln[x - 4] if x > 3 else 0), prev[x], (prev[x - 4] if x > 3 else 0)
            if f == 4:
                p = a + b - c
                q = min((abs(p - a), 0, a), (abs(p - b), 1, b), (abs(p - c), 2, c))[2]
            else:
                q = (0, a, b, (a + b) // 2)[f]
            ln[x] = (ln[x] + q) & 255
        rows.append(bytes(ln))
        prev = rows[-1]
    return w, h, rows


print("2. the pictures")
if not shutil.which("swiftc"):
    print("  SKIP swiftc is not installed (the app is macOS-only)")
else:
    T = tempfile.mkdtemp(prefix="t-app-icon-")
    b = subprocess.run(["swiftc", "-o", T + "/render", os.path.join(APP, "render-icon.swift")], capture_output=True, text=True)
    r = subprocess.run([T + "/render", T + "/App.iconset"], capture_output=True, text=True) if b.returncode == 0 else b
    check("it draws", r.returncode == 0, b.stderr + r.stderr)
    want = {"icon_%dx%d%s.png" % (s, s, x): s * n for s in (16, 32, 128, 256, 512) for x, n in (("", 1), ("@2x", 2))}
    have = sorted(os.listdir(T + "/App.iconset")) if r.returncode == 0 else []
    check("all ten files Apple's tool wants, and no other", have == sorted(want), have)
    for n in ("icon_16x16.png", "icon_32x32.png", "icon_32x32@2x.png", "icon_128x128.png", "icon_128x128@2x.png") if have else ():
        w, h, rows = png(os.path.join(T, "App.iconset", n))
        px = lambda x, y: rows[int(y * h / 1024)][int(x * w / 1024) * 4:][:4]
        dark = [x for x in range(w) for y in range(h) if rows[y][x * 4 + 3] > 200 and rows[y][x * 4] < 110]
        wide = (max(dark) - min(dark) + 1) / w * 1024 if dark else 0
        check("%s: %d px, clear corners, a light tile, a dark disc" % (n, want[n]), w == h == want[n] and px(4, 4)[3] == 0 and px(170, 512)[0] > 225
              and px(400, 420)[0] < 60 and px(170, 512)[3] == 255, (w, h, px(4, 4), px(170, 512), px(400, 420)))
        cut = px(*((442, 640) if w <= 32 else (485, 611)))      # halfway between the cut's two edges
        check("...the cut is open", cut[0] > (200 if w > 16 else 150), cut)
        check("...the mark is %s" % ("the larger, simpler one" if w <= 32 else "the fine one"),
              (384 if w <= 32 else 330) <= wide <= (512 if w <= 32 else 376), wide)
    shutil.rmtree(T, ignore_errors=True)
print("\nTESTS %d passed %d failed" % tuple(P))
sys.exit(1 if P[1] else 0)
