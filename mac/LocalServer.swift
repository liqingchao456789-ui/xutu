import Foundation

private final class NoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

@MainActor
final class LocalServer {
    private enum Status { case ready, absent, conflict }
    private let collision = "43127 端口被占用或旧版叙图仍在运行。请先关闭旧服务，再重试。"
    private var child: Process?
    private var input: FileHandle?
    private var output: FileHandle?
    private var buffer = Data()
    private let writer = DispatchQueue(label: "xutu.context")
    var contextReply: ((String) -> Void)?
    var ownsService: Bool { child?.isRunning == true && input != nil }

    func sendContext(_ line: String) {
        guard ownsService, let input, !stopping else { return }
        writer.async { try? input.write(contentsOf: Data((line + "\n").utf8)) }
    }

    private func received(_ data: Data) {
        buffer.append(data)
        while let end = buffer.firstIndex(of: 10) {
            let value = String(decoding: buffer[..<end], as: UTF8.self)
            buffer.removeSubrange(...end)
            if value.hasPrefix("CTX ") { contextReply?(value) }
        }
        if buffer.count > 1024 { buffer.removeAll() }
    }
    private var pending: Task<String?, Never>?
    private var stopping = false
    private let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.connectionProxyDictionary = [:]
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.timeoutIntervalForResource = 2
        return URLSession(configuration: config, delegate: NoRedirects(), delegateQueue: nil)
    }()

    private func probe() async -> Status {
        let url = URL(string: Policy.origin + "/api/catalog/status")!
        do {
            let (bytes, response) = try await session.bytes(from: url)
            guard (response as? HTTPURLResponse)?.statusCode == 200 else { return .conflict }
            var body = Data()
            for try await byte in bytes {
                guard body.count < 4096 else { return .conflict }
                body.append(byte)
            }
            struct Identity: Decodable { let name: String; let catalog: Bool; let navigation: Bool }
            let identity = try JSONDecoder().decode(Identity.self, from: body)
            return identity.name == "xutu" && identity.catalog && identity.navigation ? .ready : .conflict
        } catch let error as URLError where error.code == .cannotConnectToHost {
            return .absent
        } catch { return .conflict }
    }

    // Never run a shell or inherit NODE_OPTIONS, DYLD_* or model credentials.
    private func process(_ node: String, _ arguments: [String]) -> Process {
        let task = Process()
        task.executableURL = URL(fileURLWithPath: node)
        task.arguments = arguments
        var env = ProcessInfo.processInfo.environment.filter {
            ["USER", "HOME", "TMPDIR", "LANG", "CODEX_HOME", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY"].contains($0.key)
        }
        env["PORT"] = "43127"
        env["PATH"] = "/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
        task.environment = env
        task.currentDirectoryURL = Bundle.main.resourceURL
        task.standardInput = FileHandle.nullDevice
        task.standardOutput = FileHandle.nullDevice
        task.standardError = FileHandle.nullDevice
        return task
    }

    private func findNode() -> String? {
        for prefix in ["/usr/local", "/opt/homebrew"] {
            for suffix in ["/bin/node", "/opt/node@24/bin/node", "/opt/node@22/bin/node"] {
                let node = prefix + suffix
                guard FileManager.default.isExecutableFile(atPath: node) else { continue }
                let version = process(node, ["--version"])
                let pipe = Pipe()
                version.standardOutput = pipe
                do { try version.run() } catch { continue }
                version.waitUntilExit()
                let output = pipe.fileHandleForReading.readDataToEndOfFile()
                let parts = String(decoding: output, as: UTF8.self).dropFirst().split(separator: ".")
                guard version.terminationStatus == 0, parts.count >= 2,
                      let major = Int(parts[0]), let minor = Int(parts[1]) else { continue }
                if major > 22 || (major == 22 && minor >= 13) { return node }
            }
        }
        return nil
    }

    private func start() async -> String? {
        switch await probe() {
        case .ready: return nil
        case .conflict: return collision
        case .absent: break
        }
        guard !stopping else { return nil }
        if child?.isRunning != true {
            guard let node = findNode() else { return "需要 Node.js 22.13 或更新版本，请安装后重试。" }
            guard let path = Bundle.main.path(forResource: "server", ofType: "mjs") else {
                return "叙图服务文件缺失，请重新构建或安装应用。"
            }
            let task = process(node, [path, "--canvas-host"])
            let incoming = Pipe(), outgoing = Pipe()
            task.standardInput = incoming
            task.standardOutput = outgoing
            do { try task.run() } catch { return "无法启动叙图服务，请检查 Node.js 是否可用。" }
            child = task
            input = incoming.fileHandleForWriting
            output = outgoing.fileHandleForReading
            output?.readabilityHandler = { [weak self] handle in
                let data = handle.availableData
                if data.isEmpty { handle.readabilityHandler = nil; return }
                DispatchQueue.main.async { self?.received(data) }
            }
        }
        for _ in 0..<100 {
            try? await Task.sleep(nanoseconds: 150_000_000)
            guard !stopping else { return nil }
            switch await probe() {
            case .ready: return nil
            case .conflict: return collision
            case .absent: if child?.isRunning != true { return "叙图服务启动失败，请检查 43127 端口是否可用。" }
            }
        }
        return "叙图服务启动超时，请稍后重试。"
    }

    func connect() async -> String? {
        if let pending { return await pending.value }
        let task = Task { await start() }
        pending = task
        let result = await task.value
        pending = nil
        return result
    }

    func stop() {
        stopping = true
        try? input?.close()
        output?.readabilityHandler = nil
        pending?.cancel()
        session.invalidateAndCancel()
        if let child, child.isRunning { child.terminate() }
    }
}
