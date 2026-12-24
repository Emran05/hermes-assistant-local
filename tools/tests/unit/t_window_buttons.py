#!/usr/bin/env python3
"""t_window_buttons.py — the window's own buttons in the page's top bar.

The page's top bar is 52 px tall and macOS puts the close/minimise/zoom
buttons for a thinner title bar, 10 px too high. `enum TitleBar`
(app/main.swift) tells AppKit once how tall the bar is; AppKit does the rest.

The REAL TitleBar, GROUND and HermesWebView are lifted out of main.swift and
compiled into a harness (see _dictation_swift.py) with a window made like the
app's. That window is NEVER ordered in: the process may not activate, every
way to show the window is a crash, and events go straight to the view a hit
test finds. The app itself is never built or launched.

    python3 t_window_buttons.py
"""
import os
import re
import sys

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
        print("  FAIL %s %s" % (name, detail))


src = SW.read_source(os.path.join(SW.REPO, "app", "main.swift"))
page = SW.read_source(os.path.join(SW.REPO, "dashboard", "index.html"))

# ---- read, not run ----
build = src[src.find("func applicationDidFinishLaunching"):]
at, shown = build.find("TitleBar.apply(to: window)"), build.find("window.makeKeyAndOrderFront(nil)")
check("the height is set before the window is first shown", 0 < at < shown, (at, shown))
check("no toolbar (it moves the buttons against the page's own)",
      not re.search(r"\bNSToolbar\(", src))
m = re.search(r"enum TitleBar \{\s*static let height: CGFloat = (\d+)\b", src)
mid = re.search(r"--strip-mid:(\d+)px", page)
check("the bar's height is a number in enum TitleBar", m is not None)
if m and mid:        # a page that names the line its bar is centred on
    check("the buttons' line is the page's --strip-mid",
          int(m.group(1)) == 2 * int(mid.group(1)), (m.group(1), mid.group(1)))
splash = src[src.find("func showSplash("):src.find("webView.loadHTMLString(html")]
check("the splash uses the page's two grounds and no gradient",
      "background:#FAFAFA" in splash and "background:#141415" in splash and "gradient" not in splash)

# ---- run ----
if not SW.available():
    print("  SKIP swiftc is not installed (the app is macOS-only)")
else:
    pieces = [SW.extract(src, h) for h in
              ("enum TitleBar {", "let GROUND = NSColor(name: nil) {", "final class HermesWebView: WKWebView {")]
    check("main.swift declares TitleBar, GROUND and HermesWebView", all(pieces))
    if all(pieces):
        main = r'''
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
var drags = 0, zooms = 0
final class Hidden: NSWindow {
    override func order(_ p: NSWindow.OrderingMode, relativeTo o: Int) { if p != .out { fatalError("shown") } }
    override func orderFront(_ s: Any?) { fatalError("shown") }
    override func orderFrontRegardless() { fatalError("shown") }
    override func makeKeyAndOrderFront(_ s: Any?) { fatalError("shown") }
    override func performDrag(with e: NSEvent) { drags += 1 }
    override func performZoom(_ s: Any?) { zooms += 1 }
}
let w = Hidden(contentRect: NSRect(x: 0, y: 0, width: 1440, height: 900),
               styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
               backing: .buffered, defer: false)
w.isReleasedWhenClosed = false
w.titlebarAppearsTransparent = true
w.titleVisibility = .hidden
w.isMovableByWindowBackground = true
let kinds: [NSWindow.ButtonType] = [.closeButton, .miniaturizeButton, .zoomButton]
func box(_ k: NSWindow.ButtonType) -> NSRect {      // from the window's top left, as the page measures
    let b = w.standardWindowButton(k)!, r = b.convert(b.bounds, to: nil)
    return NSRect(x: r.minX, y: w.frame.height - r.maxY, width: r.width, height: r.height)
}
let before = kinds.map(box)
TitleBar.apply(to: w)
w.backgroundColor = GROUND
let conf = WKWebViewConfiguration()
conf.websiteDataStore = .nonPersistent()              // nothing is left in ~/Library
let wv = HermesWebView(frame: .zero, configuration: conf)
w.contentView = wv
let frameView = wv.superview!

// Measured on macOS 26. What an older one does with the height was not: there
// only "in the bar, and it stays put" is asked.
let known = ProcessInfo.processInfo.operatingSystemVersion.majorVersion >= 26
let has = w.responds(to: NSSelectorFromString("setTitlebarHeight:"))
let want = known ? TitleBar.height / 2 : box(.closeButton).midY
func centred() -> Bool { kinds.allSatisfy { abs(box($0).midY - want) <= 0.5 } }
check("this macOS has the setter", has || !known)
check("the buttons are centred in the bar", centred() && box(.closeButton).maxY < TitleBar.height, "\(kinds.map(box))")
check("they keep their x", kinds.map(box).map(\.minX) == before.map(\.minX))
check("at least 9 px between the green one and the page's button at x 80", box(.zoomButton).maxX <= 71, "\(box(.zoomButton))")
var off = 0
for i in 0..<120 {
    w.setFrame(NSRect(x: 0, y: 0, width: 900 + i * 9, height: 600 + i * 5), display: false)
    if !centred() { off += 1 }
}
check("they never leave it while the window is resized", off == 0, "\(off) of 120")
w.title = "Another"; check("nor when the title changes", centred())
w.appearance = NSAppearance(named: .darkAqua); check("nor with the appearance", centred())
w.appearance = nil
w.setFrame(NSRect(x: 0, y: 0, width: 1440, height: 900), display: false)

// what a press in the bar meets
func hit(_ x: CGFloat, _ y: CGFloat) -> NSView? { frameView.hitTest(NSPoint(x: x, y: w.frame.height - y)) }
func inPage(_ v: NSView?) -> Bool { v.map { $0 === wv || $0.isDescendant(of: wv) } ?? false }
var lost = 0
for y in stride(from: CGFloat(6), to: TitleBar.height, by: 2) {
    for x in stride(from: CGFloat(80), to: 1416, by: 6)      // the last few px are the corner that resizes
        where !inPage(hit(x, y)) { lost += 1 }
}
check("the page gets every press in the bar right of the buttons", lost == 0, "\(lost)")
check("each button gets its own", kinds.allSatisfy { hit(box($0).midX, box($0).midY) === w.standardWindowButton($0)! })

func press(_ x: CGFloat, _ y: CGFloat, clicks: Int = 1) -> String {
    let d = drags, z = zooms
    let e = NSEvent.mouseEvent(with: .leftMouseDown, location: NSPoint(x: x, y: w.frame.height - y), modifierFlags: [],
                               timestamp: 0, windowNumber: w.windowNumber, context: nil, eventNumber: 0, clickCount: clicks, pressure: 1)!
    wv.mouseDown(with: e)
    return drags > d ? "drag" : zooms > z ? "zoom" : "page"
}
check("before the page reports, the whole bar drags", press(400, 4) == "drag" && press(400, 50) == "drag" && press(400, 54) == "page")
check("and a double click zooms", press(400, 26, clicks: 2) == "zoom")
check("a press on a button starts neither", press(box(.closeButton).midX, box(.closeButton).midY) == "page")
wv.setDragRegions(band: CGRect(x: 0, y: 0, width: 1440, height: 52), noDrag: [CGRect(x: 76, y: 8, width: 36, height: 36)])
check("a listed control is the page's", press(94, 26) == "page" && press(94, 26, clicks: 2) == "page")
check("the rest of the page's band drags", press(130, 26) == "drag" && press(94, 4) == "drag")

func hex(_ n: NSAppearance.Name) -> String {
    var s = ""
    NSAppearance(named: n)!.performAsCurrentDrawingAppearance {
        let c = w.backgroundColor.usingColorSpace(.sRGB)!
        s = [c.redComponent, c.greenComponent, c.blueComponent].map { String(format: "%02X", Int(($0 * 255).rounded())) }.joined()
    }
    return s
}
check("the window's first colour is the page's ground", hex(.aqua) == "FAFAFA" && hex(.darkAqua) == "141415", hex(.aqua) + " " + hex(.darkAqua))
check("the window was never shown", !w.isVisible)
'''
        p, f, out = SW.run(["import AppKit\nimport WebKit"] + pieces, main, ("AppKit", "WebKit"))
        print("\n".join("  " + ln for ln in out.splitlines() if ln and not ln.startswith("SWIFT")))
        PASS += p
        FAIL += f

print()
print("TESTS %d passed %d failed" % (PASS, FAIL))
sys.exit(1 if FAIL else 0)
