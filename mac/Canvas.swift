import AppKit
import WebKit

final class CanvasWindow: NSWindow, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKDownloadDelegate {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }
    var onReturn: ((URL?) -> Void)?
    var onRetry: (() -> Void)?
    private let web: WKWebView
    private let explanation = NSTextField(wrappingLabelWithString: "")
    private let retry = NSButton(title: "重新连接", target: nil, action: nil)
    private let statusPanel = NSStackView()
    private var ready = false

    init(store: WKWebsiteDataStore = .default()) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = store
        web = WKWebView(frame: .zero, configuration: config)
        super.init(contentRect: CGRect(x: 0, y: 0, width: 900, height: 640),
                   styleMask: .borderless, backing: .buffered, defer: true)
        isRestorable = false
        isReleasedWhenClosed = false
        collectionBehavior = [.moveToActiveSpace, .fullScreenAuxiliary]
        isOpaque = false
        backgroundColor = .clear
        hasShadow = true
        title = "叙图画布"
        guard let view = contentView else { return }
        view.wantsLayer = true
        view.layer?.cornerRadius = 12
        view.layer?.masksToBounds = true
        view.layer?.backgroundColor = NSColor.windowBackgroundColor.cgColor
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
            if isVisible && Policy.isCanvas(web.url) {
                web.evaluateJavaScript("window.dispatchEvent(new Event('xutu-resume'))")
            }
        } else if !web.isLoading {
            showStatus(nil)
            web.load(URLRequest(url: Policy.canvas))
        }
    }

    private func trusted(_ frame: WKFrameInfo) -> Bool {
        let origin = frame.securityOrigin
        return isVisible && !web.isHidden && frame.isMainFrame && Policy.isCanvas(web.url)
            && origin.protocol == "http" && origin.host == "127.0.0.1" && origin.port == Policy.canvas.port
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.webView === web, message.name == "xutu",
              message.body as? String == "close", trusted(message.frameInfo) else { return }
        goBack()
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
        if isKeyWindow { makeFirstResponder(web) }
    }

    private func failed() {
        ready = false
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
