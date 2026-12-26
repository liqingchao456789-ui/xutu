import AppKit
import WebKit

final class CanvasWindow: NSWindow, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKDownloadDelegate {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }
    // This borderless window mirrors an existing host frame. AppKit's normal
    // placement adjustment would shift the overlay at the menu bar or Dock.
    override func constrainFrameRect(_ frameRect: NSRect, to screen: NSScreen?) -> NSRect {
        frameRect
    }
    var onReturn: ((URL?) -> Void)?
    var onRetry: (() -> Void)?
    var onContext: ((String) -> Void)?
    private let web: WKWebView
    private let explanation = NSTextField(wrappingLabelWithString: "")
    private let retry = NSButton(title: "重新连接", target: nil, action: nil)
    private let statusPanel = NSStackView()
    private var ready = false
    private var clientReady = false
    private var entryPending = false
    private var entryThread = ""
    private var visit = ""
    private var returning = false

    init(store: WKWebsiteDataStore = .default()) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = store
        // The background may loop a muted, inline local movie. Never autoplay audio.
        config.mediaTypesRequiringUserActionForPlayback = .audio
        web = WKWebView(frame: .zero, configuration: config)
        super.init(contentRect: CGRect(x: 0, y: 0, width: 900, height: 640),
                   styleMask: .borderless, backing: .buffered, defer: true)
        isRestorable = false
        isReleasedWhenClosed = false
        collectionBehavior = [.moveToActiveSpace, .fullScreenAuxiliary]
        isOpaque = true
        backgroundColor = .windowBackgroundColor
        hasShadow = false
        title = "叙图画布"
        guard let view = contentView else { return }
        retry.target = self
        retry.action = #selector(reconnect)
        let back = NSButton(title: "返回 Codex", target: self, action: #selector(goBack))
        let buttons = NSStackView(views: [back, retry])
        buttons.orientation = .horizontal
        explanation.alignment = .center
        explanation.maximumNumberOfLines = 4
        let stack = statusPanel
        stack.addArrangedSubview(NSTextField(labelWithString: "叙图画布"))
        stack.addArrangedSubview(explanation)
        stack.addArrangedSubview(buttons)
        stack.orientation = .vertical
        stack.spacing = 14
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            stack.widthAnchor.constraint(lessThanOrEqualTo: view.widthAnchor, constant: -32),
            explanation.widthAnchor.constraint(lessThanOrEqualToConstant: 400)
        ])
        web.frame = view.bounds
        web.autoresizingMask = [.width, .height]
        web.navigationDelegate = self
        web.uiDelegate = self
        web.configuration.userContentController.add(self, name: "xutu")
        web.isHidden = true
        view.addSubview(web)
        showStatus(nil)
    }

    @objc private func reconnect() { showStatus(nil); onRetry?() }
    @objc private func goBack() { onReturn?(nil) }

    func beginVisit(thread: String?) {
        visit = UUID().uuidString.lowercased()
        entryThread = thread ?? ""
        returning = false
        entryPending = true
        sendEntry()
    }

    // The web UI can finish booting before or after the first button click.
    // Deliver the target once, not again when the catalog refreshes.
    private func sendEntry() {
        guard entryPending, clientReady, ready, isVisible, !web.isHidden,
              Policy.isCanvas(web.url) else { return }
        entryPending = false
        onContext?("visit:" + visit)
        web.callAsyncJavaScript("""
            window.dispatchEvent(new CustomEvent('xutu-entry', {detail:{threadId,visit,inherit}}))
            """, arguments: ["threadId": entryThread, "visit": visit, "inherit": onContext != nil], in: nil, in: .page) { _ in }
    }

    func receiveContext(_ reply: String) {
        guard isVisible, ready, !entryPending, !returning, Policy.isCanvas(web.url),
              reply.hasPrefix("CTX " + visit + " ") else { return }
        web.callAsyncJavaScript("""
            window.dispatchEvent(new CustomEvent('xutu-context', {detail:reply}))
            """, arguments: ["reply": reply], in: nil, in: .page) { _ in }
    }

    func openedMessage(_ url: URL) -> String? {
        guard onContext != nil, returning, Policy.threadURL(url.lastPathComponent) == url else { return nil }
        return "opened:" + visit + ":" + url.lastPathComponent
    }

    private func handleContext(_ value: String, request: String, action: String) {
        if action == "install" || action == "remove" {
            let confirm = NSAlert()
            let installing = action == "install"
            confirm.messageText = installing ? "启用 Codex 连线继承？" : "移除叙图的提交钩子？"
            confirm.informativeText = installing
                ? "将在你的 Codex 用户配置 hooks.json 添加一项。每次提问时，Codex 会将输入交给本机脚本。脚本不保存问题，只向画布指定的会话提供连线背景。还需在 Codex 的设置中审核钩子。"
                : "只移除叙图在 hooks.json 的注册，其他钩子和已发送的对话保持原样。"
            confirm.addButton(withTitle: installing ? "安装钩子" : "移除钩子")
            confirm.addButton(withTitle: "取消")
            let current = visit
            confirm.beginSheetModal(for: self) { [weak self] result in
                guard let self, self.visit == current, self.isVisible, !self.returning else { return }
                if result == .alertFirstButtonReturn { self.onContext?(value) }
                else { self.receiveContext("CTX " + current + " " + request + " cancelled") }
            }
        } else { onContext?(value) }
    }

    // The menu, Cmd-W and the web button share a single return decision.
    // Reject any stale selection from a previous visit, and never open a
    // user-supplied URL. Build only the official local thread link from a UUID.
    func requestReturn() {
        guard isVisible, !returning else { return }
        guard ready, !web.isHidden, Policy.isCanvas(web.url), !entryPending else { goBack(); return }
        returning = true
        let request = visit
        func finish(_ target: String?) {
            guard isVisible, returning, request == visit else { return }
            returning = false
            let id = target ?? ""
            onReturn?(id == entryThread ? nil : Policy.threadURL(id))
        }
        web.callAsyncJavaScript("""
            const back = document.querySelector('button.native-back')
            return back?.dataset.visit === visit ? back.dataset.thread : ''
            """, arguments: ["visit": request], in: nil, in: .page) { result in
            finish((try? result.get()) as? String)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { finish(nil) }
    }
    private func showStatus(_ message: String?) {
        statusPanel.isHidden = false
        explanation.stringValue = message ?? "正在连接本机服务…"
        retry.isHidden = message == nil
        web.isHidden = true
    }

    func loadCanvas(error: String?) {
        if let error { showStatus(error); return }
        if ready {
            statusPanel.isHidden = true
            web.isHidden = false
            if isKeyWindow { makeFirstResponder(web) }
            sendEntry()
            if isVisible && Policy.isCanvas(web.url) {
                web.evaluateJavaScript("window.dispatchEvent(new Event('xutu-resume'))")
            }
        } else if !web.isLoading {
            clientReady = false
            showStatus(nil)
            web.load(URLRequest(url: Policy.canvas))
        }
    }

    private func isLocalPage(_ frame: WKFrameInfo) -> Bool {
        let origin = frame.securityOrigin
        return frame.isMainFrame && Policy.isCanvas(web.url)
            && origin.protocol == "http" && origin.host == "127.0.0.1" && origin.port == Policy.canvas.port
    }
    private func trusted(_ frame: WKFrameInfo) -> Bool {
        isVisible && !web.isHidden && isLocalPage(frame)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.webView === web, message.name == "xutu", isLocalPage(message.frameInfo) else { return }
        if message.body as? String == "ready" {
            clientReady = true
            sendEntry()
        } else if message.body as? String == "close" && trusted(message.frameInfo) {
            requestReturn()
        } else if trusted(message.frameInfo), ready, !entryPending, !returning, onContext != nil,
                  let value = message.body as? String,
                  let (request, action) = Policy.contextCommand(value, visit: visit) {
            handleContext(value, request: request, action: action)
        } else if trusted(message.frameInfo), ready, !entryPending, !returning,
                  let value = message.body as? String, let url = Policy.directThread(value, visit: visit) {
            returning = true
            onReturn?(url)
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        if action.targetFrame?.isMainFrame == true && action.request.httpMethod == "GET" && Policy.isCanvas(url) {
            decisionHandler(.allow)
        } else if action.shouldPerformDownload && trusted(action.sourceFrame) && Policy.isExport(url) {
            decisionHandler(.download)
        } else {
            decisionHandler(.cancel)
            if action.navigationType == .linkActivated && trusted(action.sourceFrame) && Policy.isThread(url) {
                onReturn?(url)
            }
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let valid = response.isForMainFrame && Policy.isCanvas(response.response.url)
            && (response.response as? HTTPURLResponse)?.statusCode == 200
            && response.response.mimeType == "text/html"
        decisionHandler(valid ? .allow : .cancel)
        if !valid { failed() }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard Policy.isCanvas(webView.url) else { failed(); return }
        ready = true
        statusPanel.isHidden = true
        web.isHidden = false
        sendEntry()
        if isKeyWindow { makeFirstResponder(web) }
    }

    private func failed() {
        ready = false
        clientReady = false
        showStatus("画布未能加载，请检查叙图服务后重试。")
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { failed() }
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { failed() }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { failed() }

    // Local backup import/export uses native file panels. It never invokes a scheme handler.
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping ([URL]?) -> Void) {
        guard trusted(frame) else { completionHandler(nil); return }
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = false
        panel.beginSheetModal(for: self) { completionHandler($0 == .OK ? panel.urls : nil) }
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        guard isVisible, Policy.isExport(download.originalRequest?.url) else { completionHandler(nil); return }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = (suggestedFilename as NSString).lastPathComponent
        panel.beginSheetModal(for: self) { completionHandler($0 == .OK ? panel.url : nil) }
    }
}
