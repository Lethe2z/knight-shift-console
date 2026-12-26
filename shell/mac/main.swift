// Knight Shift hafif kabuğu (Mac): pencere + macOS'un kendi tarayıcı motoru (WebKit). Windows karşılığı: ../Program.cs.
// Uygulama mantığı Node'da (main.js) çalışır; electron-shim.js bu programla Unix soketi üzerinden konuşur (satır başına bir JSON).
import AppKit
import AVFoundation
import UserNotifications
import UniformTypeIdentifiers
import WebKit

typealias Obj = [String: Any]

func jsonText(_ v: Any) -> String {
  guard let d = try? JSONSerialization.data(withJSONObject: v, options: [.fragmentsAllowed, .withoutEscapingSlashes]) else { return "null" }
  return String(decoding: d, as: UTF8.self)
}
func parse(_ s: String) -> Obj? { (try? JSONSerialization.jsonObject(with: Data(s.utf8))) as? Obj }
func num(_ o: Obj, _ k: String, _ d: Double = 0) -> Double { (o[k] as? NSNumber)?.doubleValue ?? d }
func int(_ o: Obj, _ k: String) -> Int { Int(num(o, k)) }
func str(_ o: Obj, _ k: String) -> String { o[k] as? String ?? "" }
func isWeb(_ u: String) -> Bool { ["https://", "http://", "about:blank"].contains { u.lowercased().hasPrefix($0) } }

// MARK: Node ile kanal

final class Channel {
  private var client: Int32 = -1
  private let writer = DispatchQueue(label: "dc.yaz")
  let path: String

  init() throws {
    let dir = NSTemporaryDirectory() + "ks-" + UUID().uuidString.prefix(8)
    try FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    path = dir + "/k"
  }

  // Dinlemeye başlar; Node bağlanınca satırları ana iş parçacığına verir. Bağlantı kopunca onClose çağrılır.
  func listen(onLine: @escaping (String) -> Void, onClose: @escaping () -> Void) throws {
    let server = socket(AF_UNIX, SOCK_STREAM, 0)
    var addr = sockaddr_un()
    addr.sun_family = sa_family_t(AF_UNIX)
    let size = MemoryLayout.size(ofValue: addr.sun_path)
    guard path.utf8.count < size else { throw POSIXError(.ENAMETOOLONG) }
    withUnsafeMutablePointer(to: &addr.sun_path) { p in
      p.withMemoryRebound(to: CChar.self, capacity: size) { _ = strlcpy($0, path, size) }
    }
    let ok = withUnsafePointer(to: &addr) { p in
      p.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(server, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) }
    }
    guard ok == 0, Darwin.listen(server, 1) == 0 else { throw POSIXError(.EIO) }
    writer.suspend() // bağlantı gelene kadar yazılacaklar sırada bekler
    Thread.detachNewThread { [self] in
      client = accept(server, nil, nil)
      close(server)
      try? FileManager.default.removeItem(atPath: (path as NSString).deletingLastPathComponent)
      var on: Int32 = 1
      setsockopt(client, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
      writer.resume()
      var rest = Data()
      var buf = [UInt8](repeating: 0, count: 1 << 16)
      while true {
        let n = read(client, &buf, buf.count)
        if n <= 0 { break }
        rest.append(contentsOf: buf[0..<n])
        while let i = rest.firstIndex(of: 10) {
          let line = String(decoding: rest[rest.startIndex..<i], as: UTF8.self)
          rest = Data(rest[rest.index(after: i)...])
          DispatchQueue.main.async { onLine(line) }
        }
      }
      DispatchQueue.main.async { onClose() }
    }
  }

  func send(_ line: String) {
    writer.async { [self] in
      let bytes = Array((line + "\n").utf8)
      var sent = 0
      while sent < bytes.count {
        let n = bytes[sent...].withUnsafeBytes { write(client, $0.baseAddress, $0.count) }
        if n <= 0 { return }
        sent += n
      }
    }
  }
  func event(_ w: Int, _ e: String, _ d: Any = NSNull()) { send(jsonText(["w": w, "e": e, "d": d] as Obj)) }
}

// MARK: Pencere

final class HostWindow: NSWindow {
  override var canBecomeKey: Bool { true }
  override var canBecomeMain: Bool { true }
}

// "dc" iletilerini alır; WKUserContentController güçlü referans tuttuğu için pencere araya girmez.
final class Bridge: NSObject, WKScriptMessageHandler {
  weak var host: Host?
  func userContentController(_: WKUserContentController, didReceive m: WKScriptMessage) {
    guard m.frameInfo.isMainFrame, let s = m.body as? String else { return }
    host?.page(s)
  }
}

final class Host: NSObject, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate {
  let id: Int
  let window: HostWindow
  private let web: WKWebView
  private let transparent: Bool
  private var pageURL: URL?
  private var kids: [Int: Kid] = [:]
  private var places: [Int: Obj] = [:]
  private var normalFrame: NSRect?
  private var wantFull = false, moving = false // tam ekran geçişi sürerken gelen istek, geçiş bitince uygulanır
  var lastMouseDown: NSEvent?

  init(id: Int, options o: Obj) {
    self.id = id
    transparent = o["transparent"] as? Bool ?? false
    let resizable = o["resizable"] as? Bool ?? true, frame = o["frame"] as? Bool ?? true
    let area = (NSScreen.main ?? NSScreen.screens[0]).visibleFrame
    let size = NSSize(width: min(area.width, num(o, "width", 1200)), height: min(area.height, num(o, "height", 800)))
    let rect = NSRect(x: area.midX - size.width / 2, y: area.midY - size.height / 2, width: size.width, height: size.height)
    var style: NSWindow.StyleMask = frame ? [.titled, .closable, .miniaturizable, .fullSizeContentView] : [.borderless]
    if resizable && frame { style.insert(.resizable) }
    window = HostWindow(contentRect: rect, styleMask: style, backing: .buffered, defer: false)
    window.isReleasedWhenClosed = false
    window.title = o["title"] as? String ?? "Knight Shift"
    window.titlebarAppearsTransparent = true
    window.titleVisibility = .hidden
    for b in [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton] { window.standardWindowButton(b)?.isHidden = true } // düğmeler temadan gelir
    window.minSize = NSSize(width: min(size.width, num(o, "minWidth")), height: min(size.height, num(o, "minHeight")))
    window.collectionBehavior = resizable ? [.fullScreenPrimary] : [.fullScreenNone]

    let c = WKWebViewConfiguration()
    c.mediaTypesRequiringUserActionForPlayback = []
    c.preferences.javaScriptCanOpenWindowsAutomatically = false
    if App.shared.temporaryProfile { c.websiteDataStore = App.shared.temporaryStore }
    web = WKWebView(frame: NSRect(origin: .zero, size: rect.size), configuration: c)
    super.init()
    let bridge = Bridge()
    bridge.host = self
    c.userContentController.add(bridge, name: "dc")
    web.autoresizingMask = [.width, .height]
    web.navigationDelegate = self
    web.uiDelegate = self
    let color = transparent ? NSColor.clear : Host.color(str(o, "backgroundColor"))
    window.backgroundColor = color
    window.isOpaque = !transparent
    window.hasShadow = o["hasShadow"] as? Bool ?? true
    if transparent { web.setValue(false, forKey: "drawsBackground") } else { web.underPageBackgroundColor = color }
    window.contentView = web
    window.delegate = self
  }

  private static func color(_ s: String) -> NSColor {
    let v = s.count == 7 ? Int(s.dropFirst(), radix: 16) ?? 0x07060b : 0x07060b
    return NSColor(srgbRed: CGFloat(v >> 16 & 255) / 255, green: CGFloat(v >> 8 & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1)
  }

  func start(preload: String, file: String) {
    let app = App.shared.appDir, url = app.appendingPathComponent(file)
    pageURL = url
    let script = App.shared.prelude.replacingOccurrences(of: "/*PRELOAD*/", with: preload)
    web.configuration.userContentController.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    web.loadFileURL(url, allowingReadAccessTo: URL(fileURLWithPath: "/")) // müzik ve görseller kullanıcının her klasöründen açılabilir
  }

  func post(_ json: String) { web.evaluateJavaScript("window.__dcAl(\(jsonText(json)))", completionHandler: nil) }

  func page(_ s: String) {
    // "wv" iletileri (gömülü tarayıcı sekmeleri, pencere hareketi) burada işlenir, gerisi Node'a aynen gider.
    guard s.hasPrefix("{\"wv\":"), let m = parse(s) else {
      App.shared.channel.send("{\"w\":\(id),\"e\":\"page\",\"d\":\(s)}")
      return
    }
    let k = int(m, "wv"), kid = kids[k]
    switch str(m, "op") {
    case "ac": App.shared.channel.event(id, "attach-webview", ["k": k, "src": str(m, "src")] as Obj)
    case "yer": places[k] = m; place(k)
    case "git": if isWeb(str(m, "src")), let u = URL(string: str(m, "src")) { kid?.web.load(URLRequest(url: u)) }
    case "geri": kid?.web.goBack()
    case "ileri": kid?.web.goForward()
    case "yenile": kid?.web.reload()
    case "kapat": kid?.close(); kids[k] = nil; places[k] = nil
    case "pencereyi-kapat": window.close()
    case "surukle": if let e = lastMouseDown { window.performDrag(with: e) }
    case "buyut": maximize(!isMaximized)
    default: break
    }
  }

  private func place(_ k: Int) {
    guard let v = kids[k]?.web, let m = places[k] else { return }
    let h = num(m, "h"), y = num(m, "y")
    v.frame = NSRect(x: num(m, "x"), y: web.isFlipped ? y : web.bounds.height - y - h, width: num(m, "g"), height: h)
    v.isHidden = !(m["gor"] as? Bool ?? false)
  }
  private func openKid(_ k: Int, _ src: String) {
    guard isWeb(src), kids[k] == nil, let u = URL(string: src) else { return }
    let kid = Kid(host: self, key: k)
    kids[k] = kid
    web.addSubview(kid.web)
    place(k)
    kid.web.load(URLRequest(url: u))
  }

  // MARK: Komutlar

  var isFull: Bool { window.styleMask.contains(.fullScreen) }
  var isMaximized: Bool { normalFrame != nil && !isFull }

  func maximize(_ on: Bool) {
    guard on != isMaximized, !isFull else { return }
    if on {
      normalFrame = window.frame
      window.setFrame((window.screen ?? NSScreen.screens[0]).visibleFrame, display: true, animate: true)
    } else if let f = normalFrame {
      normalFrame = nil
      window.setFrame(f, display: true, animate: true)
    }
    state()
  }

  private func applyFull() {
    if !moving, wantFull != isFull { window.toggleFullScreen(nil) }
  }
  private func fullChanged() {
    moving = false
    state()
    DispatchQueue.main.async { self.applyFull() }
  }

  func run(_ c: String, _ m: Obj, _ done: @escaping (Any?, String?) -> Void) {
    switch c {
    case "show": NSApp.activate(ignoringOtherApps: true); window.makeKeyAndOrderFront(nil)
    case "showInactive": window.orderFrontRegardless()
    case "focus": NSApp.activate(ignoringOtherApps: true); window.makeKeyAndOrderFront(nil)
    case "minimize": window.miniaturize(nil)
    case "restore": window.deminiaturize(nil)
    case "maximize": maximize(true)
    case "unmaximize": maximize(false)
    case "full": wantFull = m["on"] as? Bool ?? false; applyFull()
    case "close": window.close()
    case "size": window.setContentSize(NSSize(width: num(m, "x"), height: num(m, "y")))
    case "pos": window.setFrameTopLeftPoint(NSPoint(x: num(m, "x"), y: NSScreen.screens[0].frame.maxY - num(m, "y")))
    case "kid": openKid(int(m, "k"), str(m, "src"))
    case "js":
      web.evaluateJavaScript(str(m, "js")) { v, e in done(jsonText(v ?? NSNull()), e?.localizedDescription) }
      return
    default: break
    }
    done(nil, nil)
    state()
  }

  func state() {
    App.shared.channel.event(id, "state", ["focused": window.isKeyWindow, "minimized": window.isMiniaturized, "maximized": isMaximized, "full": isFull, "visible": window.isVisible] as Obj)
  }

  // MARK: Pencere olayları

  func windowDidBecomeKey(_: Notification) { window.makeFirstResponder(web); state() }
  func windowDidResignKey(_: Notification) { state() }
  func windowDidMiniaturize(_: Notification) { state() }
  func windowDidDeminiaturize(_: Notification) { state() }
  // Mac'in kendi kısayolu da buradan geçer; o zaman istenen durum yeni duruma eşitlenir.
  func windowWillEnterFullScreen(_: Notification) { moving = true; wantFull = true }
  func windowWillExitFullScreen(_: Notification) { moving = true; wantFull = false }
  func windowDidEnterFullScreen(_: Notification) { fullChanged() }
  func windowDidExitFullScreen(_: Notification) { fullChanged() }
  func windowDidEndLiveResize(_: Notification) { normalFrame = nil; state() }
  func windowWillClose(_: Notification) {
    for k in kids.values { k.close() }
    kids = [:]
    web.configuration.userContentController.removeAllScriptMessageHandlers()
    App.shared.hosts[id] = nil
    App.shared.channel.event(id, "closed")
  }

  // MARK: Sayfa

  func webView(_: WKWebView, didFinish _: WKNavigation!) { App.shared.channel.event(id, "did-finish-load") }
  func webView(_: WKWebView, didFail _: WKNavigation!, withError _: Error) { App.shared.channel.event(id, "did-fail-load") }
  func webView(_: WKWebView, didFailProvisionalNavigation _: WKNavigation!, withError _: Error) { App.shared.channel.event(id, "did-fail-load") }
  func webViewWebContentProcessDidTerminate(_ v: WKWebView) { v.reload() }
  func webView(_: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    guard let frame = a.targetFrame else { return decisionHandler(.cancel) } // yeni pencere açılmaz
    let u = a.request.url
    decisionHandler(!frame.isMainFrame || (u?.isFileURL == true && u?.path == pageURL?.path) ? .allow : .cancel)
  }
  func webView(_: WKWebView, requestMediaCapturePermissionFor _: WKSecurityOrigin, initiatedByFrame f: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
    decisionHandler(f.isMainFrame && type == .microphone ? .grant : .deny) // sohbette ses kaydı
  }
  func webView(_: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame _: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
    let d = NSOpenPanel()
    d.allowsMultipleSelection = p.allowsMultipleSelection
    d.canChooseDirectories = p.allowsDirectories
    d.beginSheetModal(for: window) { completionHandler($0 == .OK ? d.urls : nil) }
  }
  func webView(_: WKWebView, runJavaScriptConfirmPanelWithMessage t: String, initiatedByFrame _: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
    let a = NSAlert()
    a.messageText = t
    a.addButton(withTitle: "OK")
    a.addButton(withTitle: "Cancel")
    a.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn) }
  }
}

// MARK: Tarayıcı sekmesi

final class Kid: NSObject, WKNavigationDelegate, WKUIDelegate {
  let web: WKWebView
  private weak var host: Host?
  private let key: Int
  private var watch: [NSKeyValueObservation] = []

  init(host: Host, key: Int) {
    self.host = host
    self.key = key
    let c = WKWebViewConfiguration()
    c.websiteDataStore = App.shared.browserStore
    c.mediaTypesRequiringUserActionForPlayback = []
    web = WKWebView(frame: .zero, configuration: c)
    super.init()
    web.navigationDelegate = self
    web.uiDelegate = self
    web.isHidden = true
    watch = [
      web.observe(\.title) { [weak self] v, _ in self?.tell("page-title-updated", ["title": v.title ?? ""]) },
      web.observe(\.url) { [weak self] _, _ in self?.moved("did-navigate-in-page") },
      web.observe(\.canGoBack) { [weak self] _, _ in self?.moved("gecmis") },
      web.observe(\.canGoForward) { [weak self] _, _ in self?.moved("gecmis") },
    ]
  }
  private func tell(_ t: String, _ d: Obj = [:]) { host?.post(jsonText(d.merging(["wv": key, "t": t]) { $1 })) }
  private func moved(_ t: String) { tell(t, ["url": web.url?.absoluteString ?? "", "isMainFrame": true, "geri": web.canGoBack, "ileri": web.canGoForward]) }
  func close() { watch = []; web.stopLoading(); web.removeFromSuperview() }

  func webView(_: WKWebView, didStartProvisionalNavigation _: WKNavigation!) { tell("did-start-loading") }
  func webView(_: WKWebView, didCommit _: WKNavigation!) { moved("did-navigate") }
  func webView(_: WKWebView, didFinish _: WKNavigation!) { tell("did-stop-loading") }
  func webView(_: WKWebView, didFail _: WKNavigation!, withError _: Error) { tell("did-stop-loading") }
  func webView(_: WKWebView, didFailProvisionalNavigation _: WKNavigation!, withError _: Error) { tell("did-stop-loading") }
  func webView(_: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    let main = a.targetFrame?.isMainFrame ?? true
    decisionHandler(!main || isWeb(a.request.url?.absoluteString ?? "") ? .allow : .cancel)
  }
  func webView(_: WKWebView, decidePolicyFor r: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
    decisionHandler(r.canShowMIMEType ? .allow : .cancel) // indirme kapalı
  }
  func webView(_: WKWebView, createWebViewWith _: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures _: WKWindowFeatures) -> WKWebView? {
    if let h = host, let u = a.request.url?.absoluteString { App.shared.channel.event(h.id, "webview-open", u) }
    return nil
  }
  func webView(_: WKWebView, requestMediaCapturePermissionFor _: WKSecurityOrigin, initiatedByFrame _: WKFrameInfo, type _: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) { decisionHandler(.deny) }
}

// MARK: Uygulama

final class App: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
  static let shared = App()
  let appDir = Bundle.main.resourceURL!.appendingPathComponent("app")
  var userData = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Knight Shift")
  var temporaryProfile = false // --user-data-dir ile açılan deneme, gerçek tarayıcı verisine dokunmaz
  let temporaryStore = WKWebsiteDataStore.nonPersistent()
  lazy var browserStore: WKWebsiteDataStore = {
    if !temporaryProfile, #available(macOS 14.0, *) { return WKWebsiteDataStore(forIdentifier: UUID(uuidString: "6B1F6A52-3C0E-4E0B-9C5D-4B6E69676874")!) }
    return temporaryProfile ? .nonPersistent() : .default()
  }()
  var prelude = ""
  var hosts: [Int: Host] = [:]
  var channel: Channel!
  private let node = Process()
  private var stopping = false

  func applicationDidFinishLaunching(_: Notification) {
    for a in CommandLine.arguments where a.hasPrefix("--user-data-dir=") {
      userData = URL(fileURLWithPath: String(a.dropFirst(16)))
      temporaryProfile = true
    }
    NSApp.mainMenu = menu()
    NSEvent.addLocalMonitorForEvents(matching: [.keyDown, .leftMouseDown]) { [self] e in key(e) }
    if Bundle.main.bundleIdentifier != nil { UNUserNotificationCenter.current().delegate = self }
    do {
      try FileManager.default.createDirectory(at: userData, withIntermediateDirectories: true)
      channel = try Channel()
      try channel.listen(onLine: { [self] in receive($0) }, onClose: { [self] in stop() })
      node.executableURL = Bundle.main.executableURL!.deletingLastPathComponent().appendingPathComponent("node")
      node.arguments = [Bundle.main.resourceURL!.appendingPathComponent("shell/start.js").path]
      node.currentDirectoryURL = Bundle.main.resourceURL
      node.environment = ProcessInfo.processInfo.environment.merging(["DC_KABUK_PIPE": channel.path, "DC_KABUK_APP": appDir.path, "DC_KABUK_DATA": userData.path]) { $1 }
      node.terminationHandler = { _ in DispatchQueue.main.async { self.stop() } }
      try node.run()
    } catch {
      NSAlert(error: error).runModal()
      stop()
    }
  }
  private func stop() { stopping = true; NSApp.terminate(nil) }

  // Cmd+Q: pencereler kapanır, Node kayıtlarını yazıp çıkar, sonra program biter.
  func applicationShouldTerminate(_: NSApplication) -> NSApplication.TerminateReply {
    if stopping || hosts.isEmpty { return .terminateNow }
    for h in hosts.values { h.window.close() }
    DispatchQueue.main.asyncAfter(deadline: .now() + 5) { self.stop() }
    return .terminateCancel
  }
  func applicationShouldHandleReopen(_: NSApplication, hasVisibleWindows visible: Bool) -> Bool {
    if !visible { hosts.values.first?.window.deminiaturize(nil) }
    return true
  }

  private func key(_ e: NSEvent) -> NSEvent? {
    guard let h = hosts.values.first(where: { $0.window === e.window }) else { return e }
    if e.type == .leftMouseDown { h.lastMouseDown = e; return e }
    let f = e.modifierFlags, main = f.contains(.command) || f.contains(.control)
    let name = e.keyCode == 103 ? "F11" : e.charactersIgnoringModifiers ?? ""
    guard name == "F11" || (main && name.count == 1 && name.first!.isASCII && name.first!.isNumber) else { return e }
    channel.event(h.id, "input", ["type": "keyDown", "key": name, "control": main, "alt": f.contains(.option), "shift": f.contains(.shift)] as Obj)
    return nil
  }

  // Kopyala, yapıştır ve çıkış kısayolları Mac'te menüden gelir.
  private func menu() -> NSMenu {
    let bar = NSMenu()
    func add(_ title: String, _ items: [(String, Selector, String, NSEvent.ModifierFlags)?]) {
      let m = NSMenu(title: title)
      for i in items {
        guard let i else { m.addItem(.separator()); continue }
        m.addItem(withTitle: i.0, action: i.1, keyEquivalent: i.2).keyEquivalentModifierMask = i.3
      }
      bar.addItem(withTitle: title, action: nil, keyEquivalent: "").submenu = m
    }
    add("Knight Shift", [("Hide Knight Shift", #selector(NSApplication.hide(_:)), "h", .command), nil, ("Quit Knight Shift", #selector(NSApplication.terminate(_:)), "q", .command)])
    add("Edit", [("Undo", Selector(("undo:")), "z", .command), ("Redo", Selector(("redo:")), "z", [.command, .shift]), nil,
      ("Cut", #selector(NSText.cut(_:)), "x", .command), ("Copy", #selector(NSText.copy(_:)), "c", .command),
      ("Paste", #selector(NSText.paste(_:)), "v", .command), ("Select All", #selector(NSText.selectAll(_:)), "a", .command)])
    add("Window", [("Minimize", #selector(NSWindow.miniaturize(_:)), "m", .command), ("Close", #selector(NSWindow.close), "w", .command)])
    return bar
  }

  // MARK: Node'dan gelenler

  private func receive(_ line: String) {
    // Sayfaya giden iletiler çözülmeden aktarılır: "P<pencere> <json>"
    if line.first == "P", let b = line.firstIndex(of: " ") {
      if let w = Int(line[line.index(after: line.startIndex)..<b]) { hosts[w]?.post(String(line[line.index(after: b)...])) }
      return
    }
    guard let m = parse(line) else { return }
    run(m) { [self] v, err in
      if let i = m["i"] { channel.send(jsonText(["r": i, "v": v ?? NSNull(), "err": err ?? NSNull()] as Obj)) }
    }
  }

  private func run(_ m: Obj, _ done: @escaping (Any?, String?) -> Void) {
    let path = str(m, "path"), file = URL(fileURLWithPath: path)
    switch str(m, "c") {
    case "init": prelude = str(m, "prelude"); done(nil, nil)
    case "create":
      let h = Host(id: int(m, "w"), options: m["o"] as? Obj ?? [:])
      hosts[h.id] = h
      h.start(preload: str(m, "preload"), file: str(m, "file"))
      done(nil, nil)
    case "openDialog": openDialog(m) { done($0, nil) }
    case "openPath": done(NSWorkspace.shared.open(file) ? "" : "Could not open " + file.lastPathComponent, nil)
    case "openExternal":
      guard let u = URL(string: str(m, "url")), ["https", "http", "mailto"].contains(u.scheme?.lowercased()) else { return done(nil, "izin verilmeyen adres türü") }
      done(nil, NSWorkspace.shared.open(u) ? nil : "adres açılamadı")
    case "reveal": NSWorkspace.shared.activateFileViewerSelecting([file]); done(nil, nil)
    case "trash":
      guard path.hasPrefix("/") else { return done(nil, "tam yol gerekli") }
      do { try FileManager.default.trashItem(at: file, resultingItemURL: nil); done(nil, nil) } catch { done(nil, error.localizedDescription) }
    case "notify": notify(m); done(nil, nil)
    case let c:
      if let h = hosts[int(m, "w")] { h.run(c, m, done) } else { done(nil, nil) }
    }
  }

  private func openDialog(_ m: Obj, _ done: @escaping ([String]) -> Void) {
    let props = m["props"] as? [String] ?? [], d = NSOpenPanel()
    d.message = str(m, "title")
    d.canChooseDirectories = props.contains("openDirectory")
    d.canChooseFiles = !d.canChooseDirectories
    d.canCreateDirectories = true
    d.allowsMultipleSelection = props.contains("multiSelections")
    let ext = (m["filters"] as? [Obj] ?? []).flatMap { $0["extensions"] as? [String] ?? [] }
    if d.canChooseFiles, !ext.isEmpty, !ext.contains("*") { d.allowedContentTypes = ext.compactMap { UTType(filenameExtension: $0) } }
    let finish = { (r: NSApplication.ModalResponse) in done(r == .OK ? d.urls.map(\.path) : []) }
    if let w = hosts[int(m, "w")]?.window { d.beginSheetModal(for: w, completionHandler: finish) } else { finish(d.runModal()) }
  }

  private func notify(_ m: Obj) {
    let c = UNMutableNotificationContent(), id = int(m, "id")
    c.title = str(m, "title")
    c.body = str(m, "body")
    let center = UNUserNotificationCenter.current()
    center.requestAuthorization(options: [.alert]) { ok, _ in
      if ok { center.add(UNNotificationRequest(identifier: String(id), content: c, trigger: nil)) } else { DispatchQueue.main.async { self.channel.event(0, "notify-close", id) } }
    }
  }
  func userNotificationCenter(_: UNUserNotificationCenter, willPresent _: UNNotification, withCompletionHandler h: @escaping (UNNotificationPresentationOptions) -> Void) { h([.banner]) }
  func userNotificationCenter(_: UNUserNotificationCenter, didReceive r: UNNotificationResponse, withCompletionHandler h: @escaping () -> Void) {
    if let id = Int(r.notification.request.identifier) { DispatchQueue.main.async { self.channel?.event(0, "notify-click", id) } }
    h()
  }
}

// MARK: Güncelleme sırasındaki bekleme penceresi (update-swap.js açar): --update-splash <pid> <klasör> <başlık> <açıklama>

func runSplash(pid: pid_t, title: String, text: String) {
  let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 460, height: 150), styleMask: [.borderless], backing: .buffered, defer: false)
  w.backgroundColor = NSColor(srgbRed: 0.05, green: 0.03, blue: 0.06, alpha: 1)
  w.level = .floating
  let head = NSTextField(labelWithString: title), body = NSTextField(labelWithString: text), bar = NSProgressIndicator()
  head.font = .boldSystemFont(ofSize: 17)
  head.textColor = NSColor(srgbRed: 1, green: 0.35, blue: 0.42, alpha: 1)
  body.textColor = .init(white: 0.85, alpha: 1)
  bar.isIndeterminate = true
  bar.startAnimation(nil)
  let stack = NSStackView(views: [head, body, bar])
  stack.orientation = .vertical
  stack.spacing = 14
  stack.edgeInsets = NSEdgeInsets(top: 24, left: 28, bottom: 24, right: 28)
  w.contentView = stack
  w.center()
  w.orderFrontRegardless()
  var left = 60.0
  // Kurulumu yapan süreç bitince yeni program açılıyordur; pencere bir an sonra kapanır.
  Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { t in
    left -= 0.5
    if kill(pid, 0) != 0, left > 2 { left = 2 }
    if left <= 0 { t.invalidate(); NSApp.terminate(nil) }
  }
}

let app = NSApplication.shared
let args = CommandLine.arguments
if args.count == 6, args[1] == "--update-splash", let pid = pid_t(args[2]) {
  app.setActivationPolicy(.accessory)
  runSplash(pid: pid, title: args[4], text: args[5])
} else {
  app.setActivationPolicy(.regular)
  app.delegate = App.shared
}
app.run()
