#!/usr/bin/env python3
"""t_app_shell.py — what the page may ask of the app, and what a crash leaves.

E108: the native bridges answer only the main frame of the app's own web views,
at exactly the dashboard's origin. B18: only http(s) and the Full Disk Access
pane leave the app, and nothing but the dashboard is shown in its window. E109:
a page whose process died is loaded again, not for ever, and a hand-over from
Quick Ask outlives it. A server that redirects opens no browser and is asked
again only every 1.5 s, and a Quick Ask opened without a server works later.
"Attach a file" gets a file panel (WebKit cancels a file input without one).

The whole of app/main.swift except its last five lines (which start the app) is
compiled with the web views, page and server real, and everything that reaches
the owner's Mac replaced BY NAME (see SWAP): no window, popover or menu-bar item
is ever shown, no service started, no browser opened, the clipboard is a private
pasteboard, the home a temp folder and port 7788 a throwaway server.

    python3 t_app_shell.py
"""
import http.server
import os
import re
import shutil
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


def read(*p):
    return SW.read_source(os.path.join(SW.REPO, *p))


src = read("app", "main.swift")
build = read("app", "build-app.sh")

# ---- read, not run ----
pane = re.search(r'static let fdaPane = "([^"]+)"', src)
link = re.search(r'var FDA_URL = "([^"]+)"', read("dashboard", "aux_messages.js"))
check("the one pane the app opens is the one the grant card links to",
      pane and link and pane.group(1) == link.group(1), (pane, link))
least = re.search(r"LSMinimumSystemVersion</key><string>([\d.]+)<", build)
target = re.search(r'swiftc -O -target "\$\(uname -m\)-apple-macosx([\d.]+)"', build)
check("the app is built for the macOS its Info.plist promises",
      least and target and least.group(1) == target.group(1), (least, target))

# ---- run ----
DASH = """<!doctype html><title>dash</title><script>
window.clip=[];window.resumed=[];window.__qaFocus=function(){};window.__clipDeliver=function(t){clip.push(t)};
if(location.search!=='?bare')window.hermesQuickAskResume=function(j){resumed.push(j)};
function post(n,m){try{webkit.messageHandlers[n].postMessage(m);return true}catch(e){return false}}
function postAll(t){return [post('hermesClip',{action:'read'}),post('hermesClipWrite',{action:'write',text:t}),
 post('hermesWindow',{action:'dragRegions',band:{x:0,y:0,w:9,h:9},nodrag:[]}),post('hermes',{action:'resize',h:333}),
 post('hermes',{action:'openMain'}),post('hermes',{action:'openApproval',job:t}),post('hermes',{action:'close'})]}
function go(u,t){var a=document.createElement('a');a.href=u;if(t)a.target=t;document.body.appendChild(a);a.click();a.remove();return 1}
function frame(u){return new Promise(function(r){var f=document.createElement('iframe');f.onload=function(){r(1)};
 setTimeout(r,1500);f.src=u;document.body.appendChild(f)})}
</script><body>the dashboard"""


class Web(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        s, path = self.server, self.path.split("?")[0]
        if path == "/ctl":
            s.state = self.path.split("?")[1]
        elif path in ("/", "/index.html"):
            s.hits += s.state != "down"
        if s.state == "down" and path != "/ctl":
            self.close_connection = True
            self.connection.close()
            return
        if s.state in ("away", "rootaway") and path != "/ctl" and (s.state == "away" or path == "/"):
            self.send_response(302)
            self.send_header("Location", s.away)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if s.state == "hang" and path.endswith(".js"):
            time.sleep(20)
        if s.state == "slow" and path == "/":
            time.sleep(1.5)
        body, kind = DASH.encode(), "text/html"
        if path in ("/ctl", "/api/health"):
            body, kind = str(s.hits).encode(), "text/plain"
        elif path == "/aux_quickask.js":
            body, kind = DASH.split("<script>")[1].split("</script>")[0].encode(), "text/javascript"
        elif path.endswith(".js"):
            body, kind = b"", "text/javascript"
        try:
            self.send_response(200)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
        except OSError:
            pass

    def log_message(self, *a):
        pass


def serve():
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Web)
    s.daemon_threads, s.state, s.hits = True, "up", 0
    s.handle_error = lambda *a: None
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s


SWAP = [("NSHomeDirectory()", "testHome"), ("NSWorkspace.shared.open(", "testOpen("),
        ("NSPasteboard.general", "testBoard"), ("URLSession.shared", "testSession"),
        ("WKWebViewConfiguration()", "testConfig()"), ("/bin/launchctl", "/usr/bin/false"),
        ("func ensureServices() {", "func ensureServices() {\n        services += 1; if services > 0 { return }"),
        ("window.makeKeyAndOrderFront(nil)", "fronted += 1"), ("NSApp.activate(ignoringOtherApps: true)", "fronted += 1"),
        (".runModal()", ".testNever()"), (".beginSheetModal(", ".testNeverSheet("),
        ("NSOpenPanel()", "TestPanel()"), ("popover = NSPopover()", "popover = TestPopover()"), ("popover.show(", "testNeverShow("),
        ("NSStatusBar.system.statusItem(", "testNoItem("), ("menu.popUp(", "testNeverPop("),
        ("RegisterEventHotKey(keyCode", "testNoHotKey(keyCode"),
        ("didReceive message: WKScriptMessage) {", "didReceive message: WKScriptMessage) {\n        delivered += 1")]
NEVER = ("7788", "NSHomeDirectory", "NSWorkspace", "NSPasteboard.general", "URLSession.shared", "launchctl\"",
         "OrderFront", "orderFront(", "orderFrontRegardless", "runModal", "NSOpenPanel", "NSSavePanel", "NSStatusBar", "NSApp.activate", "makeKeyWindow",
         "WKWebViewConfiguration()", "app.run()")

HEAD = r'''
var services = 0, fronted = 0, delivered = 0, outside: [String] = []
let testHome = "%HOME%"
func testOpen(_ u: URL) { outside.append(u.absoluteString) }
let testBoard = NSPasteboard(name: NSPasteboard.Name("hermes-test-\(getpid())"))
let testSession = URLSession(configuration: .ephemeral)
func testConfig() -> WKWebViewConfiguration { let c = WKWebViewConfiguration(); c.websiteDataStore = .nonPersistent(); return c }
final class TestPopover: NSPopover {
    var up = false, closed = 0
    override var isShown: Bool { up }
    override func performClose(_ s: Any?) { closed += 1 }
    override func show(relativeTo r: NSRect, of v: NSView, preferredEdge e: NSRectEdge) { fatalError("shown") }
}
extension NSAlert {
    func testNever() -> NSApplication.ModalResponse { fatalError("shown") }
    func testNeverSheet(for w: NSWindow, completionHandler h: ((NSApplication.ModalResponse) -> Void)?) { fatalError("shown") }
}
final class TestPanel {                               // no panel is made: one could show itself
    static var made: [TestPanel] = [], pick: [URL]?
    var allowsMultipleSelection = false, canChooseFiles = true, canChooseDirectories = false, urls: [URL] = [], on: NSWindow?
    init() { TestPanel.made.append(self) }
    func testNeverSheet(for w: NSWindow, completionHandler h: @escaping (NSApplication.ModalResponse) -> Void) {
        on = w; urls = TestPanel.pick ?? [URL(fileURLWithPath: "/chosen/but/cancelled")]
        h(TestPanel.pick == nil ? .cancel : .OK)
    }
}
func testNeverShow(relativeTo r: NSRect, of v: NSView, preferredEdge e: NSRectEdge) { fatalError("shown") }
func testNeverPop(positioning p: NSMenuItem?, at: NSPoint, in v: NSView?) { fatalError("shown") }
func testNoItem(withLength l: CGFloat) -> NSStatusItem { fatalError("shown") }
func testNoHotKey(_ a: UInt32, _ b: UInt32, _ c: EventHotKeyID, _ d: EventTargetRef?, _ e: OptionBits,
                  _ f: UnsafeMutablePointer<EventHotKeyRef?>) -> OSStatus { fatalError("hot key") }
'''

MAIN = r'''
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let base = "http://127.0.0.1:%PORT%/", other = "http://127.0.0.1:%OTHER%/"
@discardableResult func wait(_ s: Double, _ done: () -> Bool = { false }) -> Bool {
    let end = Date().addingTimeInterval(s)
    while Date() < end { if done() { return true }; RunLoop.main.run(mode: .default, before: Date().addingTimeInterval(0.02)) }
    return done()
}
func js(_ v: WKWebView, _ code: String) -> String {
    var out: String?
    v.callAsyncJavaScript("return JSON.stringify(await (async()=>(\(code)))())", arguments: [:], in: nil, in: .page) { r in
        switch r { case .success(let x): out = x as? String ?? "nil"; case .failure(let e): out = "error \(e)" }
    }
    wait(3) { out != nil }
    return out ?? "no answer"
}
func ctl(_ b: String, _ s: String) -> Int {          // tell the server; how often the dashboard was fetched
    var n: Int?
    testSession.dataTask(with: URL(string: b + "ctl?" + s)!) { d, _, _ in
        let v = d.flatMap { Int(String(decoding: $0, as: UTF8.self)) } ?? -1
        DispatchQueue.main.async { n = v }
    }.resume()
    wait(5) { n != nil }
    return n ?? -1
}
func isDash(_ v: WKWebView) -> Bool { v.url?.absoluteString == base && !v.isLoading && js(v, "typeof postAll") == "\"function\"" }
func kill(_ v: WKWebView) {                         // this view's own web process, as a crash would
    if let pid = (v.value(forKey: "_webProcessIdentifier") as? NSNumber)?.int32Value, pid > 1 { Darwin.kill(pid, SIGKILL) }
}

let d = AppDelegate()
d.testWeb(); d.installPopover()
let wv = d.webView!, pop = d.popover as! TestPopover, quick = d.quickWebView!
wv.frame = NSRect(x: 0, y: 0, width: 900, height: 600)
func put(_ s: String) { testBoard.clearContents(); testBoard.setString(s, forType: .string) }
func board() -> String { testBoard.string(forType: .string) ?? "" }
func regions() -> Bool { FileManager.default.fileExists(atPath: testHome + "/.hermes/dashboard/window-regions.json") }

// ---- the splash ----
d.showSplash(); wait(10) { !wv.isLoading && js(wv, "document.body.innerText").contains("Hermes Assistant") }
check("the splash is shown", js(wv, "document.body.innerText").contains("the model can take a minute"), "\(String(describing: wv.url))")
check("...in the system's font at 15 px", js(wv, "getComputedStyle(document.body).font").contains("15px -apple-system"),
      js(wv, "getComputedStyle(document.body).font"))
put("mine")
_ = js(wv, "[webkit.messageHandlers.hermesClipWrite.postMessage({action:'write',text:'splash'}), 1]")
wait(2) { delivered > 0 }
check("the splash has no bridge", delivered == 1 && board() == "mine", "\(delivered) \(board())")
d.startRetry()
check("then the dashboard takes its place", wait(15) { isDash(wv) } && d.loaded)
check("nothing was restarted on the way", services == 0, "\(services)")

// ---- E108: each bridge answers its own page ----
_ = js(wv, "post('hermesClip',{action:'read'})")
check("clipboard read: the window's page gets the text", wait(3) { js(wv, "clip") == "[\"mine\"]" }, js(wv, "clip"))
_ = js(wv, "post('hermesClipWrite',{action:'write',text:'from page'})")
check("clipboard write: the window's page may", wait(3) { board() == "from page" }, board())
_ = js(wv, "post('hermesWindow',{action:'dragRegions',band:{x:0,y:0,w:900,h:52},nodrag:[]})")
check("drag regions: the window's page may", wait(3) { regions() })
d.loadQuickIfNeeded()
check("Quick Ask's page loads", wait(10) { !quick.isLoading && js(quick, "typeof postAll") == "\"function\"" })
put("again"); _ = js(quick, "post('hermesClip',{action:'read'})")
check("clipboard read: Quick Ask may", wait(3) { js(quick, "clip") == "[\"again\"]" }, js(quick, "clip"))
_ = js(quick, "post('hermesClipWrite',{action:'write',text:'from quick'})")
check("clipboard write: Quick Ask may", wait(3) { board() == "from quick" }, board())
_ = js(quick, "post('hermes',{action:'resize',h:500})")
check("resize: Quick Ask may", wait(3) { pop.contentSize.height == 500 }, "\(pop.contentSize)")
_ = js(quick, "post('hermes',{action:'close'})")
check("close: Quick Ask may", wait(3) { pop.closed == 1 })
_ = js(quick, "post('hermes',{action:'openMain'})")
check("openMain: Quick Ask may", wait(3) { js(wv, "resumed") == "[null]" }, js(wv, "resumed"))
_ = js(quick, "post('hermes',{action:'openApproval',job:'j\"1'})")
check("openApproval: Quick Ask may", wait(3) { js(wv, "resumed") == "[null,\"j\\\"1\"]" }, js(wv, "resumed"))

// ---- E108: and nobody else ----
func refused(_ who: String, _ v: WKWebView, _ sent: Int, _ code: String) {
    put("mine"); try? FileManager.default.removeItem(atPath: testHome + "/.hermes")
    let was = (delivered, pop.closed, js(wv, "resumed"), outside.count)
    pop.contentSize.height = 500
    let r = js(v, code)
    wait(3) { delivered >= was.0 + sent }; wait(0.3)
    check("refused: " + who, delivered == was.0 + sent && board() == "mine" && !regions() && pop.contentSize.height == 500
          && pop.closed == was.1 && js(wv, "resumed") == was.2 && js(v, "window.clip||[]") == "[]" && outside.count == was.3,
          "\(delivered - was.0) of \(sent) sent, \(board()), \(regions()), \(pop.contentSize), \(js(v, "window.clip||[]")), \(r)")
}
let inFrame = "frame('/').then(()=>{const w=document.querySelector('iframe').contentWindow;clip=[];const r=w.postAll('frame');document.querySelector('iframe').remove();return r})"
refused("a frame of the dashboard's own origin in the window", wv, 3, inFrame)
refused("the same in Quick Ask", quick, 6, inFrame)
let stray = testConfig()
for n in ["hermes", "hermesClip", "hermesClipWrite", "hermesWindow"] { stray.userContentController.add(d, name: n) }
let third = WKWebView(frame: .zero, configuration: stray)
third.load(URLRequest(url: URL(string: base)!)); wait(10) { isDash(third) }
refused("a third web view, though it shows the dashboard", third, 7, "postAll('third')")
for (name, v, n) in [("the window", wv, 3), ("Quick Ask", quick, 6)] {
    v.navigationDelegate = nil                        // put there by force: the app itself never would
    for (what, at) in [("another port of this Mac", other), ("another name for this one", base.replacingOccurrences(of: "127.0.0.1", with: "localhost"))] {
        v.load(URLRequest(url: URL(string: at)!)); wait(10) { js(v, "[location.href,typeof postAll]") == "[\"\(at)\",\"function\"]" }
        refused("\(what), shown in \(name)", v, n, "postAll('port')")
    }
    v.navigationDelegate = d
}
wv.load(URLRequest(url: DASH_URL)); wait(10) { isDash(wv) }
d.quickLoaded = false; d.loadQuickIfNeeded(); wait(10) { !quick.isLoading && js(quick, "typeof postAll") == "\"function\"" }

// ---- B18: where a link goes ----
let hits = ctl(base, "up"), otherHits = ctl(other, "up")
func ways(_ u: String) -> [(String, String)] {
    [("a link", "go(\(d.jsString(u)))"), ("a _blank link", "go(\(d.jsString(u)),'_blank')"),
     ("window.open", "[window.open(\(d.jsString(u)),'_blank','noopener'),1]")]
}
func still(_ v: WKWebView) -> Bool { js(v, "[location.href,typeof postAll]") == "[\"\(base)\",\"function\"]" }
for (v, view) in [(wv, "the window"), (quick, "Quick Ask")] {
    for u in ["https://example.com/a?b=1#c", "http://example.com/", other, Shell.fdaPane] {
        var got: [String] = []
        for (how, code) in ways(u) {
            outside = []; _ = js(v, code); wait(2) { !outside.isEmpty }; wait(0.1)
            if outside != [u] { got.append("\(how) \(outside)") }
        }
        check("\(view): \(u) leaves, once, by a link, a _blank link and window.open", got.isEmpty && still(v), "\(got)")
    }
    outside = []
    for u in ["x-apple.systempreferences:com.apple.preference.security?Privacy_Camera", "x-apple.systempreferences:", "file:///etc/hosts",
              "ssh://example.com/", "mailto:a@example.com", "shortcuts://run-shortcut?name=x", "data:text/html,x", "about:srcdoc"] {
        for (_, code) in ways(u) { _ = js(v, code) }
    }
    wait(1)
    check("\(view): another pane, a file, any other scheme go nowhere", outside.isEmpty && still(v), "\(outside)")
}
outside = []
_ = js(wv, "frame('https://example.com/')"); _ = js(wv, "frame('\(other)')")
check("a frame may not show or open another page", outside.isEmpty && js(wv, "typeof postAll") == "\"function\"", "\(outside)")
_ = js(wv, "[location.hash='#settings/connections',1]")
check("the page's own #address stays", wait(3) { wv.url?.absoluteString == base + "#settings/connections" } && outside.isEmpty)
check("neither was the dashboard fetched again nor the other port asked, and no splash",
      ctl(base, "up") == hits && ctl(other, "up") == otherHits && services == 0 && d.loaded, "\(services)")

// ---- E109 ----
var lim = CrashLimit()
check("three in a minute, then again after it", [0.0, 1, 2, 3, 61, 64].map { lim.allows(now: $0) } == [true, true, true, false, true, true])
func fetched(_ n: Int) -> Bool { ctl(base, "up") == n }
var n = ctl(base, "up")
kill(wv)
check("the window's page died: it is loaded again, once", wait(15) { isDash(wv) } && fetched(n + 1) && d.loaded && services == 0,
      "\(String(describing: wv.url)) \(services)")
kill(wv); d.openMainAndResume(job: "j2")
check("a hand-over made just then reaches the new page, once",
      wait(15) { js(wv, "window.resumed||0") == "[\"j2\"]" } && d.pendingResumeJS == nil, js(wv, "window.resumed||0"))
_ = ctl(base, "down"); d.crashes = CrashLimit(); kill(wv)
check("the server is away as well: splash and retry",
      wait(10) { js(wv, "document.body.innerText").contains("starting your local assistant") } && !d.loaded && services > 0 && d.retryTimer?.isValid == true)
d.openMainAndResume(job: "j3"); wait(1)
d.showSplash(); wait(2)
kill(wv)
check("the splash died: it is shown again", wait(10) { js(wv, "document.body.innerText").contains("starting your local assistant") })
wait(1)
check("the hand-over waits through it", d.pendingResumeJS != nil)
_ = ctl(base, "up")
check("the server is back: dashboard, and the hand-over arrives once",
      wait(15) { isDash(wv) && js(wv, "resumed") == "[\"j3\"]" } && d.pendingResumeJS == nil, js(wv, "window.resumed||0"))
wait(1); check("...only once", js(wv, "resumed") == "[\"j3\"]")

d.crashes = CrashLimit(); n = ctl(base, "slow"); wv.load(URLRequest(url: DASH_URL)); wait(0.4); kill(wv); _ = ctl(base, "up")
check("it died while the page was on its way: the dashboard is there in the end", wait(20) { isDash(wv) } && d.loaded)

final class Killer: NSObject, WKNavigationDelegate {          // a page that dies as soon as it is there
    var deaths = 0, early = false
    func webView(_ v: WKWebView, didStartProvisionalNavigation _: WKNavigation!) { if early, v.url?.absoluteString == base { die(v) } }
    func die(_ v: WKWebView) { deaths += 1; DispatchQueue.main.async { kill(v) } }
    func webView(_ v: WKWebView, didCommit _: WKNavigation!) {
        if !early, v.url?.absoluteString == base { die(v) }
    }
    func webView(_ v: WKWebView, didFinish x: WKNavigation!) { d.webView(v, didFinish: x) }
    func webView(_ v: WKWebView, didFailProvisionalNavigation x: WKNavigation!, withError e: Error) { d.webView(v, didFailProvisionalNavigation: x, withError: e) }
    func webViewWebContentProcessDidTerminate(_ v: WKWebView) { d.webViewWebContentProcessDidTerminate(v) }
}
let killer = Killer()
func left() -> Int { (Mirror(reflecting: wv).children.first { $0.label == "noDrag" }?.value as? [CGRect])?.count ?? -1 }
for early in [false, true] {
    let when = early ? "a page that dies on its way" : "a page that dies as soon as it is there"
    _ = ctl(base, early ? "slow" : "up")
    killer.deaths = 0; killer.early = early
    wv.setDragRegions(band: CGRect(x: 0, y: 0, width: 900, height: 52), noDrag: [CGRect(x: 0, y: 0, width: 900, height: 52)])
    d.crashes = CrashLimit(); wv.navigationDelegate = killer; kill(wv)
    check(when + " is given up", wait(20) { js(wv, "document.body.innerText").contains("press \u{2318}R") }, js(wv, "document.body.innerText"))
    check("...and that window can be moved by its whole bar", left() == 0, "\(left())")
    let gave = killer.deaths; wait(4)
    check("...after three tries, and then it is quiet", gave == 3 && killer.deaths == 3 && !d.loaded, "\(gave) \(killer.deaths)")
    _ = ctl(base, "up"); wv.navigationDelegate = d
    if early { d.crashes = CrashLimit(); kill(wv) } else { d.reload(nil) }
    check((early ? "that last page dying, later on," : "Reload") + " brings it back", wait(15) { isDash(wv) } && d.loaded)
}

func quickUp() -> Bool { !quick.isLoading && js(quick, "typeof postAll") == "\"function\"" }
kill(quick); wait(1.5)
check("Quick Ask's page died while closed: nothing is loaded", !d.quickLoaded && !quickUp())
d.loadQuickIfNeeded()
check("...until it is opened, and then it is Quick Ask, not the dashboard",
      wait(10) { quickUp() } && js(quick, "document.querySelectorAll('#qa').length") == "1", js(quick, "document.body.innerHTML"))
pop.up = true; kill(quick); wait(0.2)
check("it died while open: it loads again", wait(10) { quickUp() } && d.quickLoaded)
for _ in 0..<4 { kill(quick); wait(1) }
check("...three times a minute at most", !d.quickLoaded && !quickUp())
check("the window's page did not notice", isDash(wv))
for (state, dies, what) in [("down", false, "first opened while the server was away"), ("down", true, "that died while the server was away"),
                            ("hang", false, "opened while the server took the call and never answered")] {
    d.quickLoaded = false; d.quickCrashes = CrashLimit()
    if dies { d.loadQuickIfNeeded(); wait(10) { quickUp() } }
    _ = ctl(base, state); pop.up = true
    if dies { kill(quick) } else { d.loadQuickIfNeeded() }
    wait(3); let dead = !quickUp()
    _ = ctl(base, "up"); pop.up = false; d.loadQuickIfNeeded()
    check("Quick Ask \(what) works at the next opening", dead && wait(10) { quickUp() } && d.quickLoaded,
          "\(dead) \(d.quickLoaded) \(js(quick, "[typeof postAll,document.readyState]"))")
    _ = js(quick, "[window.mark=1]"); d.loadQuickIfNeeded(); wait(0.5)
    check("...and is not loaded again once it is there", js(quick, "window.mark||0") == "1")
}

// ---- another program on the dashboard's port, redirecting ----
for (state, what) in [("away", "every path"), ("rootaway", "only the page")] {
    _ = ctl(base, state); let asked = ctl(base, state), seen = ctl(other, "up")
    outside = []; services = 0; d.loaded = false; d.showSplash(); d.startRetry(); wait(6)
    let tries = ctl(base, state) - asked, landed = ctl(other, "up") - seen
    check("a server that redirects \(what): no browser, a try every 1.5 s, nothing of it shown",
          outside.isEmpty && (2...6).contains(tries) && (2...6).contains(services) && landed == 0
          && js(wv, "document.body.innerText").contains("starting your local assistant"),
          "\(outside.count) opened, \(tries) tries, \(services) services, \(landed) landed")
}
_ = ctl(base, "up")
check("...and the dashboard is shown when it is back", wait(15) { isDash(wv) } && d.loaded && outside.isEmpty)

// ---- Command-R ----
func fs() -> String { js(wv, "document.documentElement.getAttribute('data-fullscreen')") }
func again() { _ = js(wv, "window.old=1"); wv.reload(); wait(10) { !wv.isLoading && js(wv, "typeof old+typeof postAll") == "\"undefinedfunction\"" }; wait(0.3) }
final class Full: NSWindow { override var styleMask: NSWindow.StyleMask { get { super.styleMask.union(.fullScreen) } set {} } }
let was = d.window
again(); check("a reload in a window: the page is not told of a full screen", fs() == "null", fs())
let full = Full(contentRect: NSRect(x: 0, y: 0, width: 900, height: 600), styleMask: [.titled], backing: .buffered, defer: false)
full.isReleasedWhenClosed = false
d.window = full; again()
check("a reload in full screen: the new page knows it", fs() == "\"1\"", fs())
d.window = was; again()
services = 0
d.webView(wv, didFailProvisionalNavigation: nil, withError: NSError(domain: NSURLErrorDomain, code: NSURLErrorCancelled)); wait(0.5)
check("a load a second Command-R replaced is no failure: no splash, nothing started", d.loaded && services == 0 && isDash(wv), "\(services)")
d.webView(wv, didFailProvisionalNavigation: nil, withError: NSError(domain: NSURLErrorDomain, code: NSURLErrorCannotConnectToHost)); wait(0.5)
check("...a real one still is", !d.loaded && services == 1, "\(services)")
check("...and the dashboard comes back", wait(15) { isDash(wv) } && d.loaded)

// ---- a full screen that did not come about ----
let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1200, height: 800),
                 styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
w.isReleasedWhenClosed = false
func mid() -> CGFloat { let b = w.standardWindowButton(.closeButton)!; return w.frame.height - b.convert(b.bounds, to: nil).midY }
func settle() { w.setFrame(NSRect(x: 0, y: 0, width: w.frame.width + 10, height: 800), display: false) }
w.titlebarAppearsTransparent = true; w.titleVisibility = .hidden
TitleBar.apply(to: w); settle()
let up = mid()
NotificationCenter.default.post(name: NSWindow.willEnterFullScreenNotification, object: w); settle()
let lost = mid()
d.windowDidFailToEnterFullScreen(w); settle()
check("the buttons are back in the middle of the bar (y \(up), \(lost) without)", mid() == up, "\(mid())")
if ProcessInfo.processInfo.operatingSystemVersion.majorVersion >= 26 { check("...which AppKit alone would not do", lost != up && up == 26) }

// ---- "Attach a file" ----
d.window = w
func pick(_ v: WKWebView, _ files: [URL]?, _ attr: String, _ doc: String = "document") -> String {
    TestPanel.made = []; TestPanel.pick = files
    return js(v, "new Promise(r=>{const f=\(doc).createElement('input');f.type='file';\(attr);\(doc).body.appendChild(f);"
        + "f.onchange=async()=>{const o=[];for(const x of f.files)o.push(x.name+':'+await x.text());r(o)};"
        + "f.addEventListener('cancel',()=>r('cancel'));f.click();setTimeout(()=>r('nothing'),2500)})")
}
let files = ["a.txt", "b \u{e9}.txt"].map { URL(fileURLWithPath: testHome + "/" + $0) }
try? FileManager.default.createDirectory(atPath: testHome, withIntermediateDirectories: true)
for (i, u) in files.enumerated() { try? "text \(i)".write(to: u, atomically: true, encoding: .utf8) }
var got = pick(wv, files, "f.multiple=true")
check("a file input opens one panel on the window, and the page can read what was chosen",
      got == "[\"a.txt:text 0\",\"b \u{e9}.txt:text 1\"]" && TestPanel.made.count == 1 && TestPanel.made[0].on === w, got)
check("...several files, no folders", TestPanel.made.first.map { $0.allowsMultipleSelection && $0.canChooseFiles && !$0.canChooseDirectories } == true)
got = pick(wv, [files[0]], "f.multiple=false")
check("...one file when the page asks for one", got == "[\"a.txt:text 0\"]" && TestPanel.made.first?.allowsMultipleSelection == false, got)
got = pick(wv, nil, "f.multiple=true")
check("Cancel chooses nothing, and the next press works", got == "\"cancel\"" && TestPanel.made.count == 1
      && pick(wv, files, "f.multiple=true").contains("text 1"), got)
got = pick(quick, files, "f.multiple=true")
check("Quick Ask gets no panel on the window", got == "\"cancel\"" && TestPanel.made.isEmpty, got)
got = js(wv, "frame('/').then(()=>1)") + pick(wv, files, "f.multiple=true", "document.querySelector('iframe').contentDocument")
check("...and neither does a frame", got == "1\"cancel\"" && TestPanel.made.isEmpty, got)

// ---- Command-W ----
d.buildMenu()
let closing = NSApp.mainMenu!.items.flatMap { $0.submenu?.items ?? [] }.filter { $0.keyEquivalent == "w" }
let keysUsed = NSApp.mainMenu!.items.flatMap { $0.submenu?.items ?? [] }.filter { !$0.keyEquivalent.isEmpty }.map { "\($0.keyEquivalentModifierMask.rawValue)\($0.keyEquivalent)" }
check("the menu has one Close, on Command-W, for whichever window is in front",
      closing.count == 1 && closing[0].title == "Close" && closing[0].keyEquivalentModifierMask == .command && closing[0].target == nil, "\(closing)")
check("...and no two commands share a key", Set(keysUsed).count == keysUsed.count, "\(keysUsed)")
final class Closing: NSWindow { var closed = 0; override func close() { closed += 1 } }
let shut = Closing(contentRect: NSRect(x: 0, y: 0, width: 900, height: 600), styleMask: %MASK%, backing: .buffered, defer: false)
shut.isReleasedWhenClosed = false; shut.delegate = d
let inside = NSView(frame: .zero); shut.contentView!.addSubview(inside)
if let c = closing.first?.action {                    // from the page outwards, as the key reaches it
    check("Command-W closes the main window", inside.tryToPerform(c, with: nil) && wait(2) { shut.closed == 1 }, "\(shut.closed)")
    let had = pop.closed
    check("...and in Quick Ask its popover, once", quick.tryToPerform(c, with: nil) && pop.closed == had + 1 && shut.closed == 1, "\(pop.closed - had) \(shut.closed)")
}
check("closing the window does not quit the app", !d.applicationShouldTerminateAfterLastWindowClosed(NSApp))
shut.delegate = nil

check("no window was ever shown", !w.isVisible && NSApp.windows.allSatisfy { !$0.isVisible })
testBoard.releaseGlobally()
'''

if not SW.available():
    print("  SKIP swiftc is not installed (the app is macOS-only)")
else:
    TMP = tempfile.mkdtemp(prefix="t-app-shell-")
    a, b = serve(), serve()
    a.away = "http://localhost:%d/login" % b.server_address[1]
    body = src[:src.index("\nlet app = NSApplication.shared")]
    at = body.index("        let cfg = WKWebViewConfiguration()\n        // The main window's WebView")
    web = body[at:body.index("        window.delegate = self\n", at)]
    body = body.replace("127.0.0.1:7788", "127.0.0.1:%d" % a.server_address[1]) + \
        "\nextension AppDelegate { func testWeb() {\n" + web + "} }\n"
    gone = [k for k, _ in SWAP if k not in body]
    for k, v in SWAP:
        body = body.replace(k, v)
    code = re.sub(r"(?m)//.*$", "", body)
    left = [k for k in NEVER if k in code]
    check("nothing in the program under test can reach the owner's Mac", not gone and not left, (gone, left))
    if not gone and not left:
        mask = re.search(r"styleMask: (\[\.titled, [^\]]*fullSizeContentView\])", src).group(1)    # the main window's own
        main = MAIN.replace("%MASK%", mask).replace("%PORT%", str(a.server_address[1])).replace("%OTHER%", str(b.server_address[1]))
        p, f, out = SW.run([HEAD.replace("%HOME%", TMP + "/home"), body], main,
                           ("AppKit", "WebKit", "Carbon", "ServiceManagement"), timeout=400)
        print("\n".join("  " + ln for ln in out.splitlines() if ln and not ln.startswith("SWIFT")))
        PASS += p
        FAIL += f
    for s in (a, b):
        s.shutdown()
    shutil.rmtree(TMP, ignore_errors=True)

print()
print("TESTS %d passed %d failed" % (PASS, FAIL))
sys.exit(1 if FAIL else 0)
