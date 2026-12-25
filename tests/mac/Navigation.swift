import AppKit
import WebKit

// Uses the production window with nonpersistent storage, a synthetic loopback
// catalog, no desktop application and no access to any actual Codex thread.
@main
struct Navigation {
    @MainActor static func main() {
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        app.finishLaunching()
        let window = CanvasWindow(store: .nonPersistent())
        window.setFrame(CGRect(x: 0, y: 0, width: 1440, height: 890), display: false)
        window.ignoresMouseEvents = true
        window.alphaValue = 0
        let ids = ["00000000-0000-7000-8000-000000000001", "00000000-0000-7000-8000-000000000002"]
        let owners = ["虚构书展","社区书屋"]
        guard let web = window.contentView?.subviews.compactMap({ $0 as? WKWebView }).first,
              !web.configuration.websiteDataStore.isPersistent else { fatalError("unexpected storage") }
        var count = 0
        window.onReturn = { url in
            let expected = count < 2 ? Policy.threadURL(ids[1-count]) : nil
            guard expected == url else {
                print("wrong return URL for visit",count, url?.absoluteString ?? "nil")
                exit(3)
            }
            count += 1
            window.orderOut(nil)
        }
        window.loadCanvas(error: nil)
        Task { @MainActor in
            for index in 0..<3 {
                let from = index % 2
                window.orderFrontRegardless()
                window.beginVisit(thread: ids[from])
                window.loadCanvas(error: nil)
                let check = """
                (() => {
                  const marked = document.querySelector('article[data-codex-current]')
                  const owner = marked?.querySelector('.owner-label')?.title
                  const back = document.querySelector('button.native-back')
                  const map = document.querySelector('.mapBox')?.getBoundingClientRect()
                  const box = marked?.getBoundingClientRect()
                  const centered = !!box && Math.abs(box.x + box.width/2 - map.x - map.width/2)<4
                     && Math.abs(box.y + box.height/2 - map.y - map.height/2)<4
                  const selected = document.querySelector('.project-tree .tree .current')
                  const ready = owner === '\(owners[from])' && centered && selected?.dataset.treeNode === marked.dataset.card
                    && back.dataset.visit && !back.dataset.thread && !document.querySelector('.drawer')
                  return {ready:!!ready,owner,centered,back:back?.dataset.thread,tree:selected?.dataset.treeNode,card:marked?.dataset.card}
                })()
                """
                var state:[String:Any]=[:]
                for _ in 0..<70 {
                    try? await Task.sleep(nanoseconds: 125_000_000)
                    if let result = try? await web.evaluateJavaScript(check) as? [String:Any] { state=result }
                    if state["ready"] as? Bool == true { break }
                }
                guard state["ready"] as? Bool == true else {print("not centered",index,state);exit(4)}
                print("PASS exact ID, centered card and selected sidebar row on visit",index)
                if index<2 {
                    _ = try? await web.evaluateJavaScript("""
                        document.querySelector('article[data-project-root="false"]:not([data-codex-current])').click()
                    """)
                    try? await Task.sleep(nanoseconds: 220_000_000)
                }
                if index == 1 { window.requestReturn() }
                else { _ = try? await web.evaluateJavaScript("document.querySelector('button.native-back').click()") }
                for _ in 0..<20 where count == index {
                    try? await Task.sleep(nanoseconds: 100_000_000)
                }
                guard count == index+1 else { print("no return",index);exit(5) }
            }
            print("PASS button, Cmd-W path, ordinary return without a target")
            exit(0)
        }
        withExtendedLifetime(window) { app.run() }
    }
}
