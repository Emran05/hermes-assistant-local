// Hermes Assistant — native macOS shell for the local dashboard.
// A lightweight AppKit window with an embedded WKWebView pointed at the
// local hub (127.0.0.1:7788). On launch it makes sure the launchd services
// (model server + dashboard) are up, shows a splash until the backend
// responds, then loads the UI. No network beyond localhost.

import AppKit
import WebKit
import Carbon.HIToolbox        // RegisterEventHotKey — system-wide hotkey, no Accessibility TCC
import ServiceManagement       // SMAppService.mainApp — open-at-login
import SQLite3                 // P2.4 — read ~/Library/Messages/chat.db (FDA lives here)

let DASH_URL = URL(string: "http://127.0.0.1:7788/")!
let HEALTH_URL = URL(string: "http://127.0.0.1:7788/api/health")!
let SERVICES = ["com.hermes.mlx-server", "com.hermes.dashboard"]

// The page's own ground (--ground in dashboard/index.html): #141415 on a dark
// Mac, #FAFAFA on a light one, so neither flashes the other before it loads.
let GROUND = NSColor(name: nil) { a in
    a.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
        ? NSColor(srgbRed: 20 / 255, green: 20 / 255, blue: 21 / 255, alpha: 1)
        : NSColor(srgbRed: 250 / 255, green: 250 / 255, blue: 250 / 255, alpha: 1)
}

// Who may use the native bridges (E108) and where a link may go (B18). Both ask
// for exactly the dashboard's origin: another port of this Mac is another program.
enum Shell {
    // The Message Center's grant card (FDA_URL in dashboard/aux_messages.js), and
    // the only thing that is not a web page the app ever hands to macOS.
    static let fdaPane = "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles"

    static func isDashboard(_ scheme: String?, _ host: String?, _ port: Int?) -> Bool {
        scheme == DASH_URL.scheme && host == DASH_URL.host && port == DASH_URL.port
    }
    static func accepts(_ m: WKScriptMessage, from own: [WKWebView?]) -> Bool {
        let o = m.frameInfo.securityOrigin
        return own.contains { $0 != nil && $0 === m.webView }
            && m.frameInfo.isMainFrame && isDashboard(o.protocol, o.host, o.port)
    }
    // about:blank is the splash: loadHTMLString without a base URL.
    static func staysHere(_ url: URL) -> Bool {
        url.absoluteString == "about:blank" || isDashboard(url.scheme, url.host, url.port)
    }
    static func mayLeave(_ url: URL) -> Bool {
        ["http", "https"].contains(url.scheme?.lowercased()) || url.absoluteString == fdaPane
    }
}

// A web page that dies is loaded again, three times a minute at most: one that
// dies as soon as it loads must not go round for ever (E109).
struct CrashLimit {
    private var at: [TimeInterval] = []
    mutating func allows(now: TimeInterval = ProcessInfo.processInfo.systemUptime) -> Bool {
        at = at.filter { now - $0 < 60 } + [now]
        return at.count <= 3
    }
}

// Popover shell: a ~6-line HTML doc loaded with baseURL = the dashboard origin,
// so every fetch('/api/…'), /motion.min.js, /aux_quickask.js, /aux_clip.js is
// same-origin (NSAllowsLocalNetworking already true).  The two aux files carry
// the whole UX; this is only the bootstrap.
let QUICKASK_HTML = """
<!doctype html><meta charset="utf-8">
<script>window.__HERMES_QUICKASK__=1;</script>
<div id="qa" style="padding:16px;font:13px -apple-system,sans-serif;color:#64748B">starting your local assistant…</div>
<script src="/motion.min.js"></script>
<script src="/aux_quickask.js"></script>
<script src="/aux_clip.js"></script>
"""

// ==========================================================================
// The main window has no title bar of its own: .fullSizeContentView plus a
// hidden, transparent titlebar hands every pixel to this web view, and WebKit
// ignores Electron's `-webkit-app-region: drag` — so nothing on screen starts a
// window drag. dashboard/aux_window.js posts the header's geometry over the
// `hermesWindow` bridge (CSS pixels, top-left origin) and this view does the
// dragging. Until the page reports anything — the splash, a failed load — the
// top `defaultBandH` points behave like a real title bar, so the window is
// always movable.
// ==========================================================================

// The page's top bar is 52 px tall (--strip-h in dashboard/index.html) and what
// it holds is centred in it. Told that its title bar is that tall, AppKit keeps
// the close/minimise/zoom buttons and their hover areas centred there through
// every resize and title change, and drops the height itself in full screen.
// The setter is not public API: on a macOS without it the buttons just stay
// where the system puts them. An empty NSToolbar gives the same height, but on
// macOS 26 moves the buttons to x 19-79, against the page's own button at x 80.
enum TitleBar {
    static let height: CGFloat = 52
    static func apply(to window: NSWindow) {
        guard window.responds(to: NSSelectorFromString("setTitlebarHeight:")) else { return }
        window.setValue(height, forKey: "titlebarHeight")
    }
}

// MARK-BODY: a copy of render-icon.swift's, the app icon
// Three circles of one radius, in the icon's 1024 units, y down: the disc, then the cut's two edges.
func hermesMark(small: Bool) -> CGPath {
    let r: CGFloat = small ? 234 : 180
    let arcs: [(CGFloat, CGFloat, CGFloat, CGFloat, Bool)] = small
        ? [(512, 512, 165.198, 119.832, false), (396.495, 480.992, 90.222, -33.002, true), (358.776, 349.463, 0.998, 108.182, false)]
        : [(512, 516, 161.388, 125.594, false), (433.445, 484.289, 98.374, -35.999, true), (400.821, 403.537, -7.999, 109.273, false)]
    let p = CGMutablePath()
    for (x, y, from, to, back) in arcs {
        p.addArc(center: CGPoint(x: x, y: y), radius: r, startAngle: from * .pi / 180, endAngle: to * .pi / 180, clockwise: back)
    }
    p.closeSubpath()
    return p
}
// END MARK-BODY

// Command-W in Quick Ask. Its window has no close button, so the window itself would only beep.
final class QuickAskController: NSViewController {
    weak var popover: NSPopover?
    @objc func performClose(_ sender: Any?) { popover?.performClose(sender) }
}

final class HermesWebView: WKWebView {
    static let defaultBandH = TitleBar.height

    private var band: CGRect?                      // nil ⇒ fall back to the top strip
    private var noDrag: [CGRect] = []

    // Main thread only — the script-message handler is the only caller.
    func setDragRegions(band: CGRect?, noDrag: [CGRect]) {
        self.band = band
        self.noDrag = noDrag
    }

    // We decide per click. Left at the default, AppKit would also move the
    // window whenever the user drags to select text in the chat.
    override var mouseDownCanMoveWindow: Bool { false }

    // locationInWindow → this view's space, top-left origin, which is what the
    // page measures in. isFlipped is read rather than assumed.
    private func pagePoint(_ event: NSEvent) -> CGPoint {
        let p = convert(event.locationInWindow, from: nil)
        return CGPoint(x: p.x, y: isFlipped ? p.y : bounds.height - p.y)
    }

    private func toPageRect(_ inWindow: NSRect) -> CGRect {
        let r = convert(inWindow, from: nil)
        return isFlipped ? r : CGRect(x: r.origin.x, y: bounds.height - r.maxY,
                                      width: r.width, height: r.height)
    }

    // The close/minimise/zoom buttons live in the titlebar view above us and
    // normally take the click first; if they ever do not, a drag started over
    // one of them would eat it. They are hidden in fullscreen.
    private func overWindowButton(_ p: CGPoint) -> Bool {
        guard let w = window else { return false }
        for kind in [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton] {
            guard let b = w.standardWindowButton(kind), !b.isHidden else { continue }
            if toPageRect(b.convert(b.bounds, to: nil)).insetBy(dx: -4, dy: -4).contains(p) {
                return true
            }
        }
        return false
    }

    private func isDraggable(_ p: CGPoint) -> Bool {
        let b = band ?? CGRect(x: 0, y: 0, width: bounds.width,
                               height: HermesWebView.defaultBandH)
        guard b.contains(p), !overWindowButton(p) else { return false }
        for r in noDrag where r.contains(p) { return false }
        return true
    }

    override func mouseDown(with event: NSEvent) {
        let p = pagePoint(event)
        if isDraggable(p) {
            if event.clickCount == 2 {          // a real title bar zooms on double-click
                window?.performZoom(nil)
                return
            }
            window?.performDrag(with: event)
            return
        }
        super.mouseDown(with: event)
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, NSWindowDelegate, WKUIDelegate, WKScriptMessageHandler {
    var window: NSWindow!
    var webView: HermesWebView!
    var retryTimer: Timer?
    var loaded = false

    // ---- P2.2 menu-bar quick-ask + P2.3 clipboard bridge ------------------
    var statusItem: NSStatusItem!
    var popover: NSPopover!
    var quickWebView: WKWebView!
    var hotKeyRef: EventHotKeyRef?
    var quickLoaded = false
    var pendingResumeJS: String?      // a hand-off to run once the main window has loaded
    var crashes = CrashLimit(), quickCrashes = CrashLimit()

    // ---- menu-bar info dropdown: weather · Claude usage · date · system ----
    var menuTopbar: [String: Any] = [:]   // /api/topbar cache (weather + claude)
    var menuSys: [String: Any] = [:]      // /api/sys cache (cpu/ram/disk/model)
    var menuInfoTimer: Timer?

    // ---- P2.4 Message Center: the FDA-holding app feeds the dashboard ------
    let messagesSync = MessagesSync()

    func applicationDidFinishLaunching(_ note: Notification) {
        buildMenu()
        ensureServices()

        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1440, height: 900),
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered, defer: false)
        window.title = "Hermes Assistant"
        window.minSize = NSSize(width: 900, height: 600)
        // The app stays resident in the menu bar, so closing the main window must
        // not deallocate it — reopen it from the status item or the Dock.
        window.isReleasedWhenClosed = false
        window.center()
        window.setFrameAutosaveName("HermesMainWindow")
        // The web UI paints edge-to-edge under a transparent titlebar; the
        // window's buttons float over the page's own top bar.
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.isMovableByWindowBackground = true
        TitleBar.apply(to: window)
        window.backgroundColor = GROUND

        let cfg = WKWebViewConfiguration()
        // The main window's WebView also exposes the clipboard read/write bridge
        // so aux_clip.js runs no-prompt in the dashboard (falls back to
        // navigator.clipboard when these are absent).
        let ucc = WKUserContentController()
        ucc.add(self, name: "hermesClip")
        ucc.add(self, name: "hermesClipWrite")
        ucc.add(self, name: "hermesWindow")      // page → title-bar band + no-drag rects
        cfg.userContentController = ucc
        webView = HermesWebView(frame: .zero, configuration: cfg)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.setValue(false, forKey: "drawsBackground") // let the page's own bg show, no white flash
        window.delegate = self
        window.contentView = webView
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        installStatusItem()
        installPopover()
        installHotKey()

        showSplash()
        startRetry()
        messagesSync.start()          // P2.4 — silent background chat.db → dashboard sync
    }

    // Stay alive in the menu bar when the main window is closed (a menu-bar
    // app), so the global hotkey and quick-ask keep working.
    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { false }

    // Dock-icon click with no visible window → bring the main window back.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag { showMainWindow() }
        return true
    }

    // ---- fullscreen: tell the web UI so it drops the traffic-light inset ---
    private func setFullscreen(_ on: Bool) {
        webView?.evaluateJavaScript(
            "document.documentElement.setAttribute('data-fullscreen','\(on ? "1" : "0")')",
            completionHandler: nil)
    }
    func windowDidEnterFullScreen(_ n: Notification) { setFullscreen(true) }
    func windowDidExitFullScreen(_ n: Notification) { setFullscreen(false) }
    // AppKit drops the bar's height on the way in and only puts it back on the way out.
    func windowDidFailToEnterFullScreen(_ window: NSWindow) { TitleBar.apply(to: window) }

    // ---- external links: open in the default browser, not the app shell ----
    // window.open('_blank') from widget links lands here.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url { leave(url) }
        return nil
    }
    private func leave(_ url: URL) {
        if Shell.mayLeave(url) { NSWorkspace.shared.open(url) }
    }

    // JS dialogs — WKWebView drops confirm()/alert()/prompt() to false/nil unless
    // the UI delegate implements these. Without them, the model switch/pause
    // buttons (which gate on confirm) silently do nothing.
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = NSAlert(); a.messageText = message; a.addButton(withTitle: "OK")
        if let w = window { a.beginSheetModal(for: w) { _ in completionHandler() } }
        else { a.runModal(); completionHandler() }
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = NSAlert(); a.messageText = message
        a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        let done: (NSApplication.ModalResponse) -> Void = { r in completionHandler(r == .alertFirstButtonReturn) }
        if let w = window { a.beginSheetModal(for: w, completionHandler: done) }
        else { done(a.runModal()) }
    }
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
                 defaultText: String?, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (String?) -> Void) {
        let a = NSAlert(); a.messageText = prompt
        a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        let tf = NSTextField(frame: NSRect(x: 0, y: 0, width: 240, height: 24))
        tf.stringValue = defaultText ?? ""
        a.accessoryView = tf
        let done: (NSApplication.ModalResponse) -> Void = { r in
            completionHandler(r == .alertFirstButtonReturn ? tf.stringValue : nil) }
        if let w = window { a.beginSheetModal(for: w, completionHandler: done) }
        else { done(a.runModal()) }
    }
    // "Attach a file": WebKit cancels every file input the UI delegate has no panel for.
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard let w = window, webView === self.webView, frame.isMainFrame else { completionHandler(nil); return }
        let p = NSOpenPanel()
        p.allowsMultipleSelection = parameters.allowsMultipleSelection
        p.canChooseDirectories = parameters.allowsDirectories
        p.beginSheetModal(for: w) { r in completionHandler(r == .OK ? p.urls : nil) }
    }
    // Only the dashboard (and the splash) is ever shown in the window. A direct
    // link to any other web page, another port of this Mac included, goes to the
    // browser, the grant card's link to System Settings, and nothing else anywhere.
    // In the window itself only a clicked link leaves: a redirect of the app's own
    // load would open the browser again with every retry.
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url, !Shell.staysHere(url) else {
            decisionHandler(.allow)
            return
        }
        let frame = navigationAction.targetFrame                              // nil: a new window
        if frame == nil || (frame!.isMainFrame && navigationAction.navigationType == .linkActivated) { leave(url) }
        decisionHandler(.cancel)
    }

    // ---- backend bring-up -------------------------------------------------

    func ensureServices() {
        let uid = getuid()
        for label in SERVICES {
            let p = Process()
            p.executableURL = URL(fileURLWithPath: "/bin/launchctl")
            p.arguments = ["kickstart", "gui/\(uid)/\(label)"]
            try? p.run()
        }
    }

    func startRetry(now: Bool = true) {
        retryTimer?.invalidate()
        retryTimer = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { [weak self] _ in
            self?.tryConnect()
        }
        if now { tryConnect() }
    }

    func tryConnect() {
        var req = URLRequest(url: HEALTH_URL)
        req.timeoutInterval = 2
        URLSession.shared.dataTask(with: req) { [weak self] _, resp, _ in
            guard let self = self else { return }
            if let http = resp as? HTTPURLResponse, http.statusCode == 200 {
                DispatchQueue.main.async {
                    if !self.loaded {
                        self.loaded = true
                        self.retryTimer?.invalidate()
                        self.webView.load(URLRequest(url: DASH_URL))
                    }
                }
            }
        }.resume()
    }

    // if the backend restarts underneath us, fall back to splash + retry.
    // Only react for the MAIN webView — a popover load hiccup must not splash it.
    func webView(_ wv: WKWebView, didFailProvisionalNavigation nav: WKNavigation!, withError error: Error) {
        guard wv === webView else { return }
        let e = error as NSError                                             // a second reload took its place
        if e.domain == NSURLErrorDomain, e.code == NSURLErrorCancelled { return }
        loaded = false
        showSplash()
        ensureServices()
        startRetry(now: false)      // a server that answers but whose page never loads must not spin
    }

    // Once the main window finishes loading the dashboard, run any pending
    // quick-ask hand-off (resume an approval / open the menubar session).
    // Quick Ask's own page always "finishes", even with the server away and its
    // scripts missing: then the next opening loads it again.
    func webView(_ wv: WKWebView, didFinish nav: WKNavigation!) {
        if wv === quickWebView {
            wv.evaluateJavaScript("typeof window.__qaFocus==='function'") { [weak self] up, _ in
                if (up as? Bool) != true { self?.quickLoaded = false }
            }
        }
        guard wv === webView else { return }
        if window?.styleMask.contains(.fullScreen) == true { setFullscreen(true) }   // a new page does not know
        guard pendingResumeJS != nil else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in self?.runPendingResume() }
    }

    // The hand-off waits on unless the page really took it: the splash, a page
    // still loading and one that has just died all answer something else than true.
    func runPendingResume() {
        guard let js = pendingResumeJS else { return }
        pendingResumeJS = nil
        webView.evaluateJavaScript(js) { [weak self] took, _ in
            if (took as? Bool) != true, self?.pendingResumeJS == nil { self?.pendingResumeJS = js }
        }
    }

    // The process that draws a page died and its view is blank (E109). A server
    // that is away meanwhile is didFailProvisionalNavigation's: splash and retry.
    func webViewWebContentProcessDidTerminate(_ wv: WKWebView) {
        if wv === quickWebView {
            quickLoaded = false                    // the next opening loads it again
            if popover.isShown, quickCrashes.allows() { loadQuickIfNeeded() }
        } else if wv === webView {
            if crashes.allows() {
                if loaded { webView.load(URLRequest(url: DASH_URL)) } else { showSplash(); startRetry() }
            } else {
                retryTimer?.invalidate()
                if loaded { showSplash("the window stopped working &mdash; press &#8984;R to load it again") }
                loaded = false
            }
        }
    }

    func showSplash(_ line: String = "starting your local assistant&hellip; the model can take a minute after a reboot") {
        let html = """
        <!doctype html><meta charset='utf-8'>
        <style>
          :root{color-scheme:light dark}
          body{margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;
               gap:18px;background:#FAFAFA;color:#171717;
               font:15px -apple-system,BlinkMacSystemFont,sans-serif}
          .logo{width:64px;height:64px;border-radius:18px;background:#EBEBED;
                display:flex;align-items:center;justify-content:center}
          .logo svg{width:34px;height:34px;fill:#525252}
          .sub{color:#525252;font-size:13px}
          .dots{display:inline-flex;gap:6px}
          .dots i{width:8px;height:8px;border-radius:50%;background:#737373;opacity:.35;animation:b 1.2s infinite}
          .dots i:nth-child(2){animation-delay:.18s}.dots i:nth-child(3){animation-delay:.36s}
          @keyframes b{0%,100%{opacity:.25}45%{opacity:.9}}
          @media(prefers-color-scheme:dark){body{background:#141415;color:#EDEDED}.logo{background:#232325}
            .logo svg{fill:#A1A1A6}.sub{color:#A1A1A6}.dots i{background:#8C8C92}}
        </style>
        <div class='logo'><svg viewBox='278 278 468 468'><path d='M285.76 571.78A234 234 0 1 1 395.59 714.99A234 234 0 0 0 592.74 353.54A234 234 0 0 1 285.76 571.78Z'/></svg></div>
        <div><b>Hermes Assistant</b></div>
        <div class='sub'>\(line)</div>
        <div class='dots'><i></i><i></i><i></i></div>
        """
        webView.setDragRegions(band: nil, noDrag: [])   // the last page's controls are gone
        webView.loadHTMLString(html, baseURL: nil)
    }

    // ---- menu (needed for ⌘C/⌘V/⌘W/⌘Q etc. to work) ---------------------------

    func buildMenu() {
        let main = NSMenu()

        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "About Hermes Assistant",
                        action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Hide Hermes Assistant",
                        action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(withTitle: "Quit Hermes Assistant",
                        action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        main.addItem(appItem)

        let editItem = NSMenuItem()
        let edit = NSMenu(title: "Edit")
        edit.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        edit.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
        edit.addItem(.separator())
        edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = edit
        main.addItem(editItem)

        let viewItem = NSMenuItem()
        let view = NSMenu(title: "View")
        view.addItem(withTitle: "Reload", action: #selector(reload(_:)), keyEquivalent: "r")
        let qa = NSMenuItem(title: "Quick Ask", action: #selector(toggleQuickAsk), keyEquivalent: " ")
        qa.keyEquivalentModifierMask = [.control, .option]   // display only; global hook is Carbon
        qa.target = self
        view.addItem(qa)
        viewItem.submenu = view
        main.addItem(viewItem)

        let winItem = NSMenuItem()
        let win = NSMenu(title: "Window")
        // no target: the front window closes, and in Quick Ask its popover (QuickAskController)
        win.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        win.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        win.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        winItem.submenu = win
        main.addItem(winItem)
        NSApp.windowsMenu = win

        NSApp.mainMenu = main
    }

    @objc func reload(_ sender: Any?) {
        if loaded { webView.reload() } else { ensureServices(); startRetry() }
    }

    func showMainWindow() {
        guard window != nil else { return }
        NSApp.activate(ignoringOtherApps: true)
        window.makeKeyAndOrderFront(nil)
    }
    @objc func showMainWindowAction(_ sender: Any?) { showMainWindow() }

    // ======================================================================
    // P2.2 — status item + popover + Carbon hotkey + SMAppService login item
    // ======================================================================

    // The app icon's mark, for the menu bar (isTemplate: the system tints it).
    func markTemplateImage() -> NSImage {
        let img = NSImage(size: NSSize(width: 18, height: 18), flipped: true) { _ in
            guard let ctx = NSGraphicsContext.current?.cgContext else { return false }
            let k = 14.5 / 468.0                        // the mark's 468 units on 14.5 points
            ctx.translateBy(x: 9, y: 9); ctx.scaleBy(x: k, y: k); ctx.translateBy(x: -512, y: -512)
            ctx.setFillColor(NSColor.black.cgColor)
            ctx.addPath(hermesMark(small: true)); ctx.fillPath()
            return true
        }
        img.isTemplate = true
        return img
    }

    func installStatusItem() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        if let b = statusItem.button {
            b.image = markTemplateImage()
            b.target = self
            b.action = #selector(statusItemClicked)
            b.sendAction(on: [.leftMouseUp, .rightMouseUp])
            b.toolTip = "Hermes — weather · Claude usage · system (⌃⌥Space for Quick Ask)"
        }
        fetchMenuInfo()
        menuInfoTimer = Timer.scheduledTimer(withTimeInterval: 15, repeats: true) { [weak self] _ in
            self?.fetchMenuInfo()
        }
    }

    @objc func statusItemClicked() {
        fetchMenuInfo()                    // refresh cache for next open; show cached now
        let menu = buildStatusMenu()
        if let b = statusItem.button {
            menu.popUp(positioning: nil, at: NSPoint(x: 0, y: b.bounds.height + 5), in: b)
        }
    }

    // Fetch weather+Claude (/api/topbar) and system meters (/api/sys) into the
    // menu caches. Best-effort, non-blocking; the dropdown reads whatever's cached.
    func fetchMenuInfo() {
        for (path, isTopbar) in [("api/topbar", true), ("api/sys", false)] {
            let url = DASH_URL.appendingPathComponent(path)
            URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
                guard let self = self, let data = data,
                      let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
                else { return }
                DispatchQueue.main.async {
                    if isTopbar { self.menuTopbar = obj } else { self.menuSys = obj }
                }
            }.resume()
        }
    }

    private func numStr(_ v: Any?) -> String {
        if let i = v as? Int { return "\(i)" }
        if let d = v as? Double { return "\(Int(d.rounded()))" }
        return "?"
    }
    private func hm(_ secs: Double) -> String {
        let s = Int(secs), h = Int(secs) / 3600, m = (s % 3600) / 60
        return h > 0 ? "in \(h)h \(m)m" : "in \(m)m"
    }
    private func infoRow(_ title: String) -> NSMenuItem {
        let it = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        it.isEnabled = false
        return it
    }

    func buildStatusMenu() -> NSMenu {
        let m = NSMenu()

        // date header — MM/DD/YYYY, bold
        let df = DateFormatter(); df.dateFormat = "MM/dd/yyyy"
        let today = df.string(from: Date())
        let hdr = NSMenuItem(title: today, action: nil, keyEquivalent: "")
        hdr.isEnabled = false
        hdr.attributedTitle = NSAttributedString(string: today,
            attributes: [.font: NSFont.systemFont(ofSize: 13, weight: .semibold)])
        m.addItem(hdr)
        m.addItem(.separator())

        // weather
        if let w = menuTopbar["weather"] as? [String: Any],
           (w["configured"] as? Bool) == true,
           (w["error"] as? String) == nil,
           let t = w["temp"], !(t is NSNull) {
            let city = (w["city"] as? String) ?? ""
            let desc = (w["desc"] as? String) ?? ""
            m.addItem(infoRow("Weather    \(numStr(t))°  \(city)" + (desc.isEmpty ? "" : "  ·  \(desc)")))
        }

        // Claude plan usage
        if let c = menuTopbar["claude"] as? [String: Any], (c["available"] as? Bool) == true {
            var parts: [String] = []
            if let pct = c["pct"] as? Int { parts.append("\(pct)%") }
            if let msgs = c["msgs"], !(msgs is NSNull) { parts.append("\(numStr(msgs)) msgs") }
            if let cost = c["cost"] as? Double { parts.append(String(format: "$%.2f", cost)) }
            if let r = c["reset_in"] as? Double { parts.append("resets \(hm(r))") }
            if !parts.isEmpty { m.addItem(infoRow("Claude     " + parts.joined(separator: "  ·  "))) }
        }

        // system hardware
        if !menuSys.isEmpty {
            m.addItem(infoRow("System     CPU \(numStr(menuSys["cpu_pct"]))%  ·  RAM \(numStr(menuSys["ram_pct"]))%  ·  Disk \(numStr(menuSys["disk_pct"]))% (\(numStr(menuSys["disk_free_gb"])) GB free)"))
            let online = (menuSys["model_online"] as? Bool) == true
            m.addItem(infoRow("Model      " + (online ? "online" : "sleeping / offline")))
        }

        m.addItem(.separator())
        m.addItem(withTitle: "Quick Ask", action: #selector(toggleQuickAsk), keyEquivalent: "")
        m.addItem(withTitle: "Open Dashboard", action: #selector(showMainWindowAction(_:)), keyEquivalent: "")
        let login = NSMenuItem(title: "Open at Login", action: #selector(toggleLoginItem), keyEquivalent: "")
        if #available(macOS 13.0, *) {
            login.state = (SMAppService.mainApp.status == .enabled) ? .on : .off
        }
        m.addItem(login)
        m.addItem(.separator())
        m.addItem(withTitle: "Quit Hermes Assistant", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "")

        for it in m.items where it.action != nil { it.target = self }
        m.items.last?.target = NSApp     // terminate → NSApp
        return m
    }

    func installPopover() {
        let cfg = WKWebViewConfiguration()
        let ucc = WKUserContentController()
        ucc.add(self, name: "hermes")            // quick-ask bridge (openMain / openApproval / close / resize)
        ucc.add(self, name: "hermesClip")        // clipboard read  → NSPasteboard
        ucc.add(self, name: "hermesClipWrite")   // clipboard write → NSPasteboard
        cfg.userContentController = ucc
        quickWebView = WKWebView(frame: NSRect(x: 0, y: 0, width: 380, height: 460), configuration: cfg)
        quickWebView.navigationDelegate = self
        quickWebView.uiDelegate = self
        quickWebView.setValue(false, forKey: "drawsBackground")

        let vc = QuickAskController()
        vc.view = quickWebView

        popover = NSPopover()
        vc.popover = popover
        popover.behavior = .transient
        popover.contentSize = NSSize(width: 380, height: 460)
        popover.contentViewController = vc
    }

    func loadQuickIfNeeded() {
        if quickLoaded, !quickWebView.isLoading { return }   // still loading: the server may never answer
        quickLoaded = true
        quickWebView.loadHTMLString(QUICKASK_HTML, baseURL: DASH_URL)
    }

    @objc func toggleQuickAsk() {
        guard let b = statusItem?.button else { return }
        if popover.isShown { popover.performClose(nil); return }
        NSApp.activate(ignoringOtherApps: true)
        loadQuickIfNeeded()
        popover.show(relativeTo: b.bounds, of: b, preferredEdge: .minY)
        popover.contentViewController?.view.window?.makeKey()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak self] in
            self?.quickWebView.evaluateJavaScript("window.__qaFocus&&window.__qaFocus()", completionHandler: nil)
        }
    }

    // Carbon global hotkey (default ⌃⌥Space).  System-wide hotkeys registered
    // this way do NOT need the Accessibility grant an NSEvent global monitor would.
    func installHotKey() {
        let d = UserDefaults(suiteName: "local.hermes.assistant") ?? .standard
        d.register(defaults: ["quickask.hotkey.keyCode": Int(kVK_Space),
                              "quickask.hotkey.modifiers": Int(controlKey | optionKey)])
        let keyCode = UInt32(d.integer(forKey: "quickask.hotkey.keyCode"))
        let mods = UInt32(d.integer(forKey: "quickask.hotkey.modifiers"))

        let hotID = EventHotKeyID(signature: OSType(0x484D4B59), id: 1)   // 'HMKY'
        let status = RegisterEventHotKey(keyCode, mods, hotID, GetEventDispatcherTarget(), 0, &hotKeyRef)
        if status != noErr {
            NSLog("Hermes: RegisterEventHotKey failed (%d) — status-item click still works.", status)
            return
        }
        var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetEventDispatcherTarget(), { (_, _, userData) -> OSStatus in
            guard let userData = userData else { return noErr }
            let me = Unmanaged<AppDelegate>.fromOpaque(userData).takeUnretainedValue()
            DispatchQueue.main.async { me.toggleQuickAsk() }
            return noErr
        }, 1, &spec, Unmanaged.passUnretained(self).toOpaque(), nil)
    }

    @objc func toggleLoginItem() {
        if #available(macOS 13.0, *) {
            do {
                if SMAppService.mainApp.status == .enabled { try SMAppService.mainApp.unregister() }
                else { try SMAppService.mainApp.register() }
            } catch {
                NSLog("Hermes: SMAppService toggle failed: %@", String(describing: error))
            }
        }
    }

    // JSON-encode a string for safe injection into an evaluateJavaScript expression.
    func jsString(_ s: String) -> String {
        if let d = try? JSONSerialization.data(withJSONObject: [s]),
           let str = String(data: d, encoding: .utf8) {
            return String(str.dropFirst().dropLast())   // strip the [ ] of the 1-element array
        }
        return "\"\""
    }

    // Activate the app, bring the main window forward, and resume the given job's
    // approval there (or just open the menubar session when job is nil).
    func openMainAndResume(job: String?) {
        popover.performClose(nil)
        showMainWindow()
        let arg = job != nil ? jsString(job!) : "null"
        pendingResumeJS = "window.hermesQuickAskResume?(window.hermesQuickAskResume(\(arg)),true):false"
        if loaded { runPendingResume() } else { ensureServices(); startRetry() }
    }

    // ---- hermesWindow: drag regions the page reports -----------------------
    // {x,y,w,h} in CSS pixels, top-left origin.
    private func cgRect(_ any: Any?) -> CGRect? {
        guard let d = any as? [String: Any],
              let x = d["x"] as? NSNumber, let y = d["y"] as? NSNumber,
              let w = d["w"] as? NSNumber, let h = d["h"] as? NSNumber,
              w.doubleValue > 0, h.doubleValue > 0 else { return nil }
        return CGRect(x: CGFloat(x.doubleValue), y: CGFloat(y.doubleValue),
                      width: CGFloat(w.doubleValue), height: CGFloat(h.doubleValue))
    }

    // Mirror of what the view is using, so a shell or doctor.py can see "the
    // page reported a band this tall"; geometry only, no page content.
    private func writeWindowRegions(band: CGRect?, noDrag: [CGRect]) {
        func j(_ r: CGRect) -> [String: Any] {
            return ["x": Int(r.origin.x.rounded()), "y": Int(r.origin.y.rounded()),
                    "w": Int(r.width.rounded()),    "h": Int(r.height.rounded())]
        }
        let fallback = CGRect(x: 0, y: 0, width: webView?.bounds.width ?? 0,
                              height: HermesWebView.defaultBandH)
        let obj: [String: Any] = [
            "v": 1,
            "updated_at": Date().timeIntervalSince1970,
            "source": band == nil ? "default" : "page",
            "band": j(band ?? fallback),
            "nodrag": noDrag.map(j),
            "nodrag_count": noDrag.count,
        ]
        let dir  = (NSHomeDirectory() as NSString).appendingPathComponent(".hermes/dashboard")
        let path = (dir as NSString).appendingPathComponent("window-regions.json")
        DispatchQueue.global(qos: .utility).async {
            guard let data = try? JSONSerialization.data(withJSONObject: obj,
                                                        options: [.prettyPrinted, .sortedKeys])
            else { return }
            try? FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
            try? data.write(to: URL(fileURLWithPath: path), options: .atomic)
        }
    }

    // ---- WKScriptMessageHandler: popover bridge + clipboard read/write -----
    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
        let own = message.name == "hermesWindow" ? [webView]
                : message.name == "hermes" ? [quickWebView] : [webView, quickWebView]
        guard Shell.accepts(message, from: own) else { return }
        switch message.name {
        case "hermesWindow":   // title-bar drag regions
            guard let body = message.body as? [String: Any],
                  (body["action"] as? String) == "dragRegions" else { return }
            let band = cgRect(body["band"])
            let rects = (body["nodrag"] as? [[String: Any]] ?? []).compactMap { cgRect($0) }
            webView.setDragRegions(band: band, noDrag: rects)
            writeWindowRegions(band: band, noDrag: rects)
        case "hermesClip":   // read tier 1: hand NSPasteboard text back to JS
            let s = NSPasteboard.general.string(forType: .string) ?? ""
            message.webView?.evaluateJavaScript("window.__clipDeliver&&window.__clipDeliver(\(jsString(s)))",
                                                completionHandler: nil)
        case "hermesClipWrite":   // copy-back tier 1: explicit write to NSPasteboard
            if let body = message.body as? [String: Any], let t = body["text"] as? String {
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(t, forType: .string)
            }
        case "hermes":       // quick-ask popover bridge
            guard let body = message.body as? [String: Any],
                  let action = body["action"] as? String else { return }
            switch action {
            case "close": popover.performClose(nil)
            case "openMain": openMainAndResume(job: nil)
            case "openApproval": openMainAndResume(job: body["job"] as? String)
            case "resize":
                if let h = body["h"] as? Double {
                    popover.contentSize = NSSize(width: 380, height: min(max(h, 320), 620))
                }
            default: break
            }
        default: break
        }
    }
}

// ==========================================================================
// P2.4 — Message Center sync. The signed app is the only process that can
// hold Full Disk Access, so IT reads ~/Library/Messages/chat.db and POSTs
// decoded conversation previews to the dashboard's token-guarded loopback
// ingest (/api/messages/ingest). The launchd python never opens chat.db.
//
// Flow (every 60 s + once ~10 s after launch, all off the main thread):
//   1. FDA probe: open(2) chat.db read-only — TCC denies with EPERM/EACCES
//      → POST {fda:false} so the widget shows the grant steps.
//   2. Open the LIVE db read-only: no copy, no temp file (E26). The chats
//      statement stays open while the others run, so in WAL mode all of them see
//      one moment, and Messages goes on writing.
//   3. Query it: last ~14 chats w/ last message, unread, today,
//      participants, service; decode attributedBody (byte-scan); convert
//      Apple-epoch dates (ns since 2001-01-01 → unix).
//   4. POST JSON (with the shared messages-token). A read that was cut short
//      (busy, changed underneath) posts nothing: the last store stands.
// Silent by design: no UI, failures just retry next tick.
// ==========================================================================

final class MessagesSync {
    private let queue = DispatchQueue(label: "local.hermes.messages-sync", qos: .utility)
    private var timer: Timer?
    private let chatDB = (NSHomeDirectory() as NSString).appendingPathComponent("Library/Messages/chat.db")
    private let tokenPath = (NSHomeDirectory() as NSString).appendingPathComponent(".hermes/dashboard/messages-token")
    private let ingestURL = URL(string: "http://127.0.0.1:7788/api/messages/ingest")!
    private let maxChats = 14
    private let previewCap = 200

    func start() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in self?.kick() }
        timer = Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in self?.kick() }
        timer?.tolerance = 5
    }

    private func kick() { queue.async { [weak self] in self?.sync() } }

    // Re-read every tick so a re-minted token self-heals without a relaunch.
    private func token() -> String {
        (try? String(contentsOfFile: tokenPath, encoding: .utf8))?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    }

    // Apple epoch: ns since 2001-01-01 on modern macOS, seconds on pre-High-Sierra rows.
    private func appleTS(_ d: Int64) -> Double {
        if d == 0 { return 0 }
        let v = Double(d)
        return 978307200.0 + (v > 1e11 ? v / 1e9 : v)
    }

    private func sync() {
        // 1. FDA probe — TCC denial surfaces as EPERM/EACCES on open(2).
        let fd = open(chatDB, O_RDONLY)
        if fd < 0 {
            postFDADenied()
            return
        }
        var head = [UInt8](repeating: 0, count: 19)
        let got = read(fd, &head, head.count)
        close(fd)

        // 2. A read-only connection to a WAL db fails when there is no -wal. Then
        // nobody has the db open and the file is complete by itself, so it is read
        // as it lies: immutable needs no -wal, no -shm and no right to write in the
        // folder. Should Messages start meanwhile, the date below tells.
        let atRest = got == head.count && head[18] == 2 && access(chatDB + "-wal", F_OK) != 0
        let before = changed()
        var db: OpaquePointer?
        guard sqlite3_open_v2(URL(fileURLWithPath: chatDB).absoluteString + (atRest ? "?immutable=1" : ""), &db,
                              SQLITE_OPEN_READONLY | SQLITE_OPEN_URI, nil) == SQLITE_OK, db != nil else {
            sqlite3_close(db)
            postFDADenied()
            return
        }
        sqlite3_busy_timeout(db, 2000)
        sqlite3_exec(db, "PRAGMA temp_store=MEMORY", nil, nil, nil)   // no sort ever spills to disk

        // 3+4. Query, then POST.
        cutShort = false
        let payload = buildPayload(db!)
        sqlite3_close(db)
        if cutShort || (atRest && changed() != before) { return }
        post(payload)
    }

    private func changed() -> Date? {
        (try? FileManager.default.attributesOfItem(atPath: chatDB))?[.modificationDate] as? Date
    }

    // Any answer but a row, the end, or "this macOS has no such column" (which
    // reads as empty, as ever) means the rows so far are not the whole story.
    private var cutShort = false
    private func ran(_ rc: Int32) -> Int32 {
        if ![SQLITE_OK, SQLITE_ROW, SQLITE_DONE, SQLITE_ERROR].contains(rc) { cutShort = true }
        return rc
    }

    // ---- SQL helpers (C API) ----------------------------------------------
    private func colText(_ st: OpaquePointer?, _ i: Int32) -> String? {
        guard let c = sqlite3_column_text(st, i) else { return nil }
        return String(cString: c)
    }

    private func colBlob(_ st: OpaquePointer?, _ i: Int32) -> Data? {
        guard let p = sqlite3_column_blob(st, i) else { return nil }
        let n = Int(sqlite3_column_bytes(st, i))
        return n > 0 ? Data(bytes: p, count: n) : nil
    }

    private func scalarInt(_ db: OpaquePointer, _ sql: String, _ binds: [Int64]) -> Int {
        var st: OpaquePointer?
        guard ran(sqlite3_prepare_v2(db, sql, -1, &st, nil)) == SQLITE_OK else { return 0 }
        defer { sqlite3_finalize(st) }
        for (i, v) in binds.enumerated() { sqlite3_bind_int64(st, Int32(i + 1), v) }
        return ran(sqlite3_step(st)) == SQLITE_ROW ? Int(sqlite3_column_int64(st, 0)) : 0
    }

    // attributedBody byte-scan (port of the dashboard's proven decoder): find
    // "NSString", skip to the next '+', read the length prefix (0x81 → u16 LE,
    // 0x82 → u32 LE, else one byte), slice as UTF-8; fallback = first
    // printable run after the marker.
    private func decodeBody(_ blob: Data) -> String {
        let raw = [UInt8](blob)
        let needle = Array("NSString".utf8)
        guard raw.count > needle.count else { return "" }
        var marker = -1
        if raw.count >= needle.count {
            outer: for i in 0...(raw.count - needle.count) {
                for j in 0..<needle.count where raw[i + j] != needle[j] { continue outer }
                marker = i
                break
            }
        }
        guard marker >= 0 else { return "" }

        var s = ""
        if let plus = raw[(marker + needle.count)...].firstIndex(of: UInt8(ascii: "+")) {
            var p = plus + 1
            if p < raw.count {
                var ln = Int(raw[p])
                if ln == 0x81, p + 2 < raw.count {
                    ln = Int(raw[p + 1]) | (Int(raw[p + 2]) << 8); p += 3
                } else if ln == 0x82, p + 4 < raw.count {
                    ln = Int(raw[p + 1]) | (Int(raw[p + 2]) << 8) |
                         (Int(raw[p + 3]) << 16) | (Int(raw[p + 4]) << 24); p += 5
                } else {
                    p += 1
                }
                let end = min(raw.count, p + max(0, min(ln, 4000)))
                if p < end {
                    s = String(decoding: raw[p..<end], as: UTF8.self)
                        .replacingOccurrences(of: "\0", with: "")
                        .replacingOccurrences(of: "\u{FFFD}", with: "")
                        .trimmingCharacters(in: .whitespacesAndNewlines)
                }
            }
        }
        if !s.isEmpty { return s }

        var out: [UInt8] = []
        var started = false
        for b in raw[min(marker + 8, raw.count)...].prefix(3000) {
            if (32..<127).contains(b) || b == 9 || b == 10 { out.append(b); started = true }
            else if started && out.count > 1 { break }
        }
        let t = String(decoding: out, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        return t.count > 1 ? t : ""
    }

    // ---- build the ingest payload ----------------------------------------
    private func buildPayload(_ db: OpaquePointer) -> [String: Any] {
        var convos: [[String: Any]] = []
        var totalUnread = 0
        var totalToday = 0

        // local midnight → Apple-epoch nanoseconds (for the per-chat today count)
        let midnight = Calendar.current.startOfDay(for: Date()).timeIntervalSince1970
        let todayAppleNS = Int64((midnight - 978307200.0) * 1e9)

        var chats: OpaquePointer?
        let chatSQL = """
            SELECT c.ROWID, c.chat_identifier, c.display_name, c.style, MAX(m.date) AS mx
            FROM chat c
            JOIN chat_message_join cmj ON cmj.chat_id = c.ROWID
            JOIN message m ON m.ROWID = cmj.message_id
            GROUP BY c.ROWID ORDER BY mx DESC LIMIT \(maxChats)
            """
        guard ran(sqlite3_prepare_v2(db, chatSQL, -1, &chats, nil)) == SQLITE_OK else {
            return envelope(fda: true, convos: [], unread: 0, today: 0)
        }
        while ran(sqlite3_step(chats)) == SQLITE_ROW {
            let cid = sqlite3_column_int64(chats, 0)
            let ident = colText(chats, 1) ?? ""
            let dname = (colText(chats, 2) ?? "").trimmingCharacters(in: .whitespaces)
            let style = Int(sqlite3_column_int(chats, 3))

            // last message in this chat
            var last: OpaquePointer?
            let lastSQL = """
                SELECT m.text, m.attributedBody, m.is_from_me, m.date,
                       m.cache_has_attachments, m.associated_message_type, h.id, m.service
                FROM message m
                LEFT JOIN handle h ON m.handle_id = h.ROWID
                JOIN chat_message_join cmj ON cmj.message_id = m.ROWID
                WHERE cmj.chat_id = ? ORDER BY m.date DESC LIMIT 1
                """
            guard ran(sqlite3_prepare_v2(db, lastSQL, -1, &last, nil)) == SQLITE_OK else { continue }
            sqlite3_bind_int64(last, 1, cid)
            guard ran(sqlite3_step(last)) == SQLITE_ROW else { sqlite3_finalize(last); continue }

            var body = colText(last, 0) ?? ""
            if body.isEmpty, let blob = colBlob(last, 1) { body = decodeBody(blob) }
            let fromMe = sqlite3_column_int(last, 2) != 0
            let date = sqlite3_column_int64(last, 3)
            let hasAtt = sqlite3_column_int(last, 4) != 0
            let isTapback = sqlite3_column_int(last, 5) != 0
            let handle = colText(last, 6)
            let service = colText(last, 7) ?? ""
            sqlite3_finalize(last)

            if body.isEmpty {
                body = hasAtt ? "Attachment" : (isTapback ? "Reaction" : "")
            }

            let unread = scalarInt(db, """
                SELECT COUNT(*) FROM message m
                JOIN chat_message_join cmj ON cmj.message_id = m.ROWID
                WHERE cmj.chat_id = ? AND m.is_from_me = 0 AND m.is_read = 0
                """, [cid])
            totalUnread += unread

            let today = scalarInt(db, """
                SELECT COUNT(*) FROM message m
                JOIN chat_message_join cmj ON cmj.message_id = m.ROWID
                WHERE cmj.chat_id = ? AND m.date >= ?
                """, [cid, todayAppleNS])
            totalToday += today

            // participants (for group flag + naming)
            var parts: [String] = []
            var pst: OpaquePointer?
            if ran(sqlite3_prepare_v2(db, """
                SELECT h.id FROM chat_handle_join chj
                JOIN handle h ON h.ROWID = chj.handle_id WHERE chj.chat_id = ?
                """, -1, &pst, nil)) == SQLITE_OK {
                sqlite3_bind_int64(pst, 1, cid)
                while ran(sqlite3_step(pst)) == SQLITE_ROW {
                    if let hid = colText(pst, 0), !hid.isEmpty { parts.append(hid) }
                }
            }
            sqlite3_finalize(pst)

            let isGroup = (style == 43) || parts.count > 1
            // raw name — the dashboard prettifies phone handles
            let name = !dname.isEmpty ? dname : (parts.first ?? (ident.isEmpty ? "Unknown" : ident))

            convos.append([
                "name": name,
                "ident": ident,
                "group": isGroup,
                "participants": max(parts.count, 1),
                "last": String(body.prefix(previewCap)),
                "from_me": fromMe,
                "sender": fromMe ? "You" : (handle ?? ident),
                "ts": appleTS(date),
                "unread": unread,
                "attachment": hasAtt,
                "reaction": isTapback,
                "today_count": today,
                "service": service,
            ])
        }
        sqlite3_finalize(chats)

        return envelope(fda: true, convos: convos, unread: totalUnread, today: totalToday)
    }

    private func envelope(fda: Bool, convos: [[String: Any]], unread: Int, today: Int,
                          reason: String? = nil) -> [String: Any] {
        var p: [String: Any] = [
            "v": 1,
            "generated_at": Date().timeIntervalSince1970,
            "fda": fda,
            "host": Host.current().localizedName ?? "Mac",
            "conversations": convos,
            "totals": ["unread": unread, "today": today],
            "token": token(),
        ]
        if let r = reason { p["reason"] = r }
        return p
    }

    private func postFDADenied() {
        post(envelope(fda: false, convos: [], unread: 0, today: 0,
                      reason: "Full Disk Access needed"))
    }

    private func post(_ payload: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: payload) else { return }
        var req = URLRequest(url: ingestURL)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.timeoutInterval = 8
        req.httpBody = data
        // Fire and forget — a failed POST just means the widget keeps its last
        // state until the next tick. Never log message content.
        URLSession.shared.dataTask(with: req).resume()
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
