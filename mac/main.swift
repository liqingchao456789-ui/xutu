import AppKit

@MainActor
private func hostWindow(of app: NSRunningApplication, matching: CGWindowID? = nil, checkUniqueness: Bool = false)
    -> (id: CGWindowID, frames: HostFrames, unique: Bool)? {
    let screens = NSScreen.screens
    // Front-to-back, visible windows only. No titles, images, AX APIs or event monitors.
    guard !app.isHidden, !app.isTerminated, let top = screens.first?.frame.maxY,
          let rows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                               kCGNullWindowID) as? [[String: Any]] else { return nil }
    let visible = screens.map(\.visibleFrame)
    var first: (id: CGWindowID, frames: HostFrames, unique: Bool)?
    for row in rows {
        guard row[kCGWindowOwnerPID as String] as? pid_t == app.processIdentifier,
              let id = row[kCGWindowNumber as String] as? CGWindowID,
              matching == nil || matching == id,
              row[kCGWindowLayer as String] as? Int == 0,
              (row[kCGWindowAlpha as String] as? CGFloat ?? 1) > 0,
              let bounds = row[kCGWindowBounds as String] as? [String: Any],
              let rect = CGRect(dictionaryRepresentation: bounds as CFDictionary) else { continue }
        if let frames = HostFrames(rect, primaryTop: top, screens: visible) {
            if let first { return (first.id, first.frames, false) }
            first = (id, frames, true)
            if !checkUniqueness { break }
        }
    }
    return first
}

@MainActor
final class App: NSObject, NSApplicationDelegate {
    private let service = LocalServer()
    private let panel = ButtonPanel()
    private var canvas: CanvasWindow?
    private var host: NSRunningApplication?
    private var activeWindow: CGWindowID?
    private var openingUntil: TimeInterval = 0
    private var target: HostFrames?
    private var position = Placement()
    private var enabled = true
    private var timer: Timer?
    private let status = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    private let notice = NSMenuItem(title: "正在连接叙图…", action: nil, keyEquivalent: "")
    private let toggle = NSMenuItem(title: "显示画布按钮", action: #selector(toggleButton), keyEquivalent: "")
    private let goBack = NSMenuItem(title: "返回 Codex", action: #selector(closeCanvas), keyEquivalent: "")
    private let positionFile = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("org.xutu.canvas/position.json")

    func applicationDidFinishLaunching(_ notification: Notification) {
        if let data = try? Data(contentsOf: positionFile),
           let saved = try? JSONDecoder().decode(Placement.self, from: data) { position = saved }
        installMenu()
        panel.button.onClick = { [weak self] in self?.openCanvas() }
        panel.button.onDrag = { [weak self] origin, final in self?.move(to: origin, final: final) }
        let center = NSWorkspace.shared.notificationCenter
        for name in [NSWorkspace.didActivateApplicationNotification, NSWorkspace.activeSpaceDidChangeNotification] {
            center.addObserver(self, selector: #selector(refresh), name: name, object: nil)
        }
        timer = Timer.scheduledTimer(timeInterval: 0.22, target: self, selector: #selector(refresh),
                                     userInfo: nil, repeats: true)
        timer?.tolerance = 0.04
        refresh()
        // Initialize WebKit out of view. The page waits for visibility before
        // discovering the local catalog. No input focus is taken at launch.
        let window = CanvasWindow()
        if let target { window.setFrame(target.canvas, display: false) }
        canvas = window
        connect(preload: true)
    }

    func applicationWillTerminate(_ notification: Notification) {
        timer?.invalidate()
        NSWorkspace.shared.notificationCenter.removeObserver(self)
        service.stop()
    }

    private func installMenu() {
        let image = NSImage(size: NSSize(width: 18, height: 18), flipped: false) { _ in
            CanvasButton.mark(at: CGPoint(x: 1.5, y: 2), color: .black)
            return true
        }
        image.isTemplate = true
        status.button?.image = image
        status.button?.toolTip = "叙图画布"
        let menu = NSMenu()
        menu.addItem(notice)
        menu.addItem(.separator())
        toggle.state = .on
        toggle.target = self
        menu.addItem(toggle)
        menu.addItem(withTitle: "恢复按钮位置", action: #selector(resetPosition), keyEquivalent: "").target = self
        goBack.target = self
        goBack.isHidden = true
        menu.addItem(goBack)
        menu.addItem(.separator())
        menu.addItem(withTitle: "退出叙图画布", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        status.menu = menu

        // A menu-bar accessory still needs a responder chain for WebKit editing shortcuts.
        let main = NSMenu()
        let app = NSMenu()
        main.addItem(withTitle: "叙图画布", action: nil, keyEquivalent: "").submenu = app
        app.addItem(withTitle: "返回 Codex", action: #selector(closeCanvas), keyEquivalent: "w").target = self
        app.addItem(withTitle: "退出叙图画布", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let edit = NSMenu(title: "编辑")
        main.addItem(withTitle: "编辑", action: nil, keyEquivalent: "").submenu = edit
        for (name, selector, key) in [("撤销", "undo:", "z"), ("重做", "redo:", "Z"), ("剪切", "cut:", "x"),
                                       ("复制", "copy:", "c"), ("粘贴", "paste:", "v"), ("全选", "selectAll:", "a")] {
            edit.addItem(withTitle: name, action: Selector(selector), keyEquivalent: key)
        }
        NSApp.mainMenu = main
    }

    private func connect(preload: Bool = false) {
        Task {
            let error = await service.connect()
            configureContext()
            notice.title = error ?? "叙图画布 · 本机服务已连接"
            if preload || canvas?.isVisible == true { canvas?.loadCanvas(error: error) }
        }
    }

    private func configureContext() {
        canvas?.onContext = nil
        guard service.ownsService else { return }
        canvas?.onContext = { [weak self] in self?.service.sendContext($0) }
        service.contextReply = { [weak self] in self?.canvas?.receiveContext($0) }
    }

    @objc private func refresh() {
        let front = NSWorkspace.shared.frontmostApplication
        if let canvas, canvas.isVisible {
            if front == nil && ProcessInfo.processInfo.systemUptime < openingUntil { return }
            if let host, !host.isHidden, !host.isTerminated,
               front == host || front?.processIdentifier == getpid() {
                // Follow only the window we entered from, even when WebKit
                // has keyboard focus or another Codex panel is in front.
                if let activeWindow, let match = hostWindow(of: host, matching: activeWindow) {
                    let rect = match.frames.canvas
                    if canvas.frame != rect { canvas.setFrame(rect, display: true) }
                }
                let level: NSWindow.Level = front == host ? .floating : .normal
                if canvas.level != level { canvas.level = level }
                return
            }
            // Another app gained focus. Hide without trying to reactivate either app.
            canvas.orderOut(nil)
            goBack.isHidden = true
        }
        guard enabled, let front, front.bundleIdentifier == Policy.hostApp, let frames = hostWindow(of: front)?.frames else {
            target = nil
            if panel.isVisible { panel.orderOut(nil) }
            return
        }
        host = front
        target = frames
        let rect = position.rect(in: frames.buttonArea)
        if rect != panel.frame { panel.setFrame(rect, display: true) }
        if !panel.isVisible { panel.orderFrontRegardless() }
    }

    private func move(to point: CGPoint, final: Bool) {
        guard let target, panel.isVisible else { return }
        position = Placement.at(point, in: target.buttonArea)
        panel.setFrame(position.rect(in: target.buttonArea), display: true)
        if final { save() }
    }

    private func save() {
        do {
            try FileManager.default.createDirectory(at: positionFile.deletingLastPathComponent(),
                                                    withIntermediateDirectories: true)
            try JSONEncoder().encode(position).write(to: positionFile, options: .atomic)
        } catch { notice.title = "未能保存画布按钮位置" }
    }

    @objc private func resetPosition() { position = Placement(); save(); refresh() }
    @objc private func toggleButton() {
        enabled.toggle()
        toggle.state = enabled ? .on : .off
        if !enabled && canvas?.isVisible == true { closeCanvas() }
        refresh()
    }

    private func openCanvas() {
        guard enabled, let host, NSWorkspace.shared.frontmostApplication == host,
              let current = hostWindow(of: host, checkUniqueness: true) else { return }
        let entry = current.unique ? DesktopRoute.current() : nil
        activeWindow = current.id
        panel.orderOut(nil)
        // Ask once, during the click, before the first WebKit initialization.
        openingUntil = ProcessInfo.processInfo.systemUptime + 2
        if #available(macOS 14, *) { NSApp.activate() } else { NSApp.activate(ignoringOtherApps: true) }
        let window = canvas ?? CanvasWindow()
        canvas = window
        configureContext()
        window.onReturn = { [weak self] url in self?.returnToHost(url) }
        window.onRetry = { [weak self] in self?.connect() }
        window.setFrame(current.frames.canvas, display: true)
        window.hidesOnDeactivate = false
        goBack.isHidden = false
        window.level = .floating
        window.makeKeyAndOrderFront(nil)
        window.beginVisit(thread: entry)
        connect()
    }

    @objc private func closeCanvas() { canvas?.requestReturn() }

    private func returnToHost(_ url: URL?) {
        guard let canvas, canvas.isVisible else { return }
        let front = NSWorkspace.shared.frontmostApplication
        canvas.orderOut(nil)
        goBack.isHidden = true
        guard let host, host.bundleIdentifier == Policy.hostApp, !host.isTerminated,
              front?.processIdentifier == getpid() || front == host else { return }
        if #available(macOS 14, *) { NSApp.yieldActivation(to: host) }
        if let url, Policy.isThread(url), let bundle = host.bundleURL {
            let config = NSWorkspace.OpenConfiguration()
            config.activates = true
            config.addsToRecentItems = false
            config.createsNewApplicationInstance = false
            let opened = canvas.openedMessage(url)
            NSWorkspace.shared.open([url], withApplicationAt: bundle, configuration: config) { [weak self] app, error in
                guard error == nil, app?.bundleIdentifier == Policy.hostApp, let opened else { return }
                DispatchQueue.main.async { self?.service.sendContext(opened) }
            }
        } else {
            host.activate(options: [])
        }
    }
}

@main
struct Launcher {
    @MainActor static func main() {
        let application = NSApplication.shared
        application.setActivationPolicy(.accessory)
        let delegate = App()
        application.delegate = delegate
        withExtendedLifetime(delegate) { application.run() }
    }
}
