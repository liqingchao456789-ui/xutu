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
        window.ignoresMouseEvents = true
        window.alphaValue = 0
        let ids = ["00000000-0000-7000-8000-000000000001", "00000000-0000-7000-8000-000000000002"]
        let owners = ["虚构书展","社区书屋"]
        guard let web = window.contentView?.subviews.compactMap({ $0 as? WKWebView }).first,
              !web.configuration.websiteDataStore.isPersistent else { fatalError("unexpected storage") }
        var count = 0
        var submitted = false
        window.onReturn = { url in
            if count == 3, let url {
                guard window.openedMessage(url)?.hasSuffix(":"+ids[0]) == true else { exit(36) }
            }
            let expected = count == 3 ? Policy.threadURL(ids[0]) : count < 2 ? Policy.threadURL(ids[1-count]) : nil
            guard expected == url else {
                print("wrong return URL for visit",count, url?.absoluteString ?? "nil")
                exit(3)
            }
            count += 1
            window.orderOut(nil)
        }
        window.loadCanvas(error: nil)
        Task { @MainActor in
            for index in 0..<4 {
                let from = index % 2
                let frame = [CGRect(x: 0, y: 0, width: 1512, height: 949),
                             CGRect(x: 85, y: 72, width: 1180, height: 730),
                             CGRect(x: 0, y: 0, width: 1440, height: 890)][min(index,2)]
                window.setFrame(frame, display: true)
                window.orderFrontRegardless()
                guard window.frame == frame, window.isOpaque,
                      window.contentView?.bounds == CGRect(origin: .zero, size: frame.size),
                      web.frame == window.contentView?.bounds,
                      (window.contentView?.layer?.cornerRadius ?? 0) == 0 else {
                    print("host bounds mismatch",frame,window.frame,web.frame);exit(8)
                }
                print("PASS opaque edge-to-edge WebKit frame",frame.size)
                if index == 3 {
                    var current = ""
                    window.onContext = { line in
                        if line.hasPrefix("visit:") { current = String(line.dropFirst(6)); return }
                        guard let (req, op) = Policy.contextCommand(line, visit: current) else { exit(31) }
                        var state = "ready"
                        if op == "arm" {
                            let value = line.components(separatedBy: ":").last!
                            guard let data = Data(base64Encoded: value),
                                  let payload = try? JSONSerialization.jsonObject(with: data) as? [String:String],
                                  payload["thread"] == ids[0],
                                  payload["text"]?.contains("本期使用冷色调") == true,
                                  !submitted else { exit(32) }
                            submitted = true
                            state = "armed"
                        } else if op != "status" { print("unexpected operation",op);exit(33) }
                        window.receiveContext("CTX "+current+" "+req+" "+state)
                    }
                }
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
                  return {ready:!!ready,owner,centered,back:back?.dataset.thread,tree:selected?.dataset.treeNode,card:marked?.dataset.card,
                    dx:box && box.x + box.width/2 - map.x - map.width/2,
                    dy:box && box.y + box.height/2 - map.y - map.height/2}
                })()
                """
                var state:[String:Any]=[:]
                for _ in 0..<70 {
                    try? await Task.sleep(nanoseconds: 125_000_000)
                    if let result = try? await web.evaluateJavaScript(check) as? [String:Any] { state=result }
                    if state["ready"] as? Bool == true { break }
                }
                guard state["ready"] as? Bool == true else {print("not centered",index,state);exit(4)}
                try? await Task.sleep(nanoseconds: 300_000_000)
                let stable = try? await web.evaluateJavaScript(check) as? [String:Any]
                guard stable?["ready"] as? Bool == true else {
                    print("moved after resize",index,stable ?? [:]);exit(12)
                }
                print("PASS exact ID, centered card and selected sidebar row on visit",index)
                if index == 0 {
                    let group = """
                    (() => {
                      const row = document.querySelector('.current-project .nav-folder')
                      const label = document.querySelector('header .project-status .title-btn')
                      const root = Array.from(document.querySelectorAll('[data-project-root="true"]'))
                        .find(n => n.dataset.owner === row?.closest('[data-project-id]')?.dataset.projectId)
                      const hit = root?.querySelector('button.project-toggle')
                      const state = label?.querySelector('em')?.textContent
                      const same = label?.querySelector('span')?.textContent === '\(owners[from])'
                        && label?.querySelector('small')?.textContent.includes('1 段对话')
                      const visible = !!document.querySelector('[data-codex-current]')
                      if (!same || !hit || row.getAttribute('aria-expanded') !== hit.getAttribute('aria-expanded')) return false
                      if (visible !== (row.getAttribute('aria-expanded') === 'true')) return false
                      if (visible !== (state === '已展开')) return false
                      const motion = document.querySelector('.app').dataset.codexMotion === 'full'
                      if (visible) {
                        row.click()
                        const layer = document.querySelector('.fold-departures')
                        if (!motion) return !layer
                        return !!layer?.inert && layer.getAttribute('aria-hidden') === 'true'
                          && !layer.querySelector('[data-card],button,.react-flow__handle')
                          && !!layer.querySelector('div')?.getAnimations().length
                      }
                      if (state !== '已折叠') return false
                      window.sawArrival = !motion
                      const observer = new MutationObserver(() => {
                        const node = document.querySelector('[data-codex-current]')?.closest('.react-flow__node')
                        if (!node) return
                        observer.disconnect()
                        queueMicrotask(() => {
                          window.sawArrival = window.sawArrival || node.getAnimations().some(a =>
                            a.effect.getKeyframes().some(frame => frame.translate && Number(frame.opacity) === 0))
                        })
                      })
                      observer.observe(document.querySelector('.react-flow__nodes'), { childList: true })
                      hit.click()
                      return true
                    })()
                    """
                    for step in 0..<2 {
                        let changed = try? await web.evaluateJavaScript(group) as? Bool
                        guard changed == true else {print("project status inconsistent",step);exit(6)}
                        try? await Task.sleep(nanoseconds: 450_000_000)
                    }
                    let restored = try? await web.evaluateJavaScript("""
                        !!document.querySelector('article[data-codex-current]')
                          && window.sawArrival && !document.querySelector('.fold-departures,.tree[inert]')
                          && document.querySelector('header .title-btn em')?.textContent === '已展开'
                    """) as? Bool
                    guard restored == true else {print("project card did not reopen");exit(7)}
                    print("PASS WebKit project header, inert fold, animated arrival and layer cleanup")
                    let steps = [
                        "document.querySelector('.open-places').click()",
                        "document.querySelector('.places-panel .place-add').click()",
                        "document.querySelector('.place-name input').value && document.querySelector('.places-panel .primary').click()",
                        "document.querySelector('.open-places').click()",
                        "document.querySelector('.place-preview') && document.querySelector('.places-panel .place-add:nth-of-type(2)').click()"
                    ]
                    for step in steps {
                        do { _ = try await web.evaluateJavaScript(step) }
                        catch { print("WebKit view action failed", step, error);exit(9) }
                        try? await Task.sleep(nanoseconds: 150_000_000)
                    }
                    let isolated = try? await web.evaluateJavaScript("""
                        document.querySelectorAll('.nav-folder[aria-expanded="true"]').length === 1
                        && document.querySelectorAll('article[data-project-root="false"]').length === 1
                        && !!document.querySelector('.previous-place')
                    """) as? Bool
                    guard isolated == true else {print("could not isolate project");exit(10)}
                    _ = try? await web.evaluateJavaScript("document.querySelector('.previous-place').click()")
                    try? await Task.sleep(nanoseconds: 460_000_000)
                    let resumed = try? await web.evaluateJavaScript("""
                        !document.querySelector('.previous-place') && document.querySelectorAll('article[data-project-root="false"]').length === 2
                    """) as? Bool
                    guard resumed == true else {print("previous view missing");exit(11)}
                    print("PASS WebKit save and preview, toggle only project and restore previous view")
                    // Exercise OS appearance changes in this window only. No global defaults,
                    // real data store or user's desktop theme is changed.
                    func expectTheme(_ expected: String) async {
                        let check = """
                            document.querySelector('.app')?.dataset.theme === '\(expected)'
                              && document.querySelectorAll('.scene-surface, .scene-light').length === 1
                              && !!document.querySelector('[data-codex-current]')
                            """
                        for _ in 0..<25 {
                            if (try? await web.evaluateJavaScript(check) as? Bool) == true { return }
                            try? await Task.sleep(nanoseconds: 80_000_000)
                        }
                        print("WebKit did not switch to", expected)
                        exit(13)
                    }
                    window.appearance = NSAppearance(named: .aqua)
                    await expectTheme("pine")
                    window.appearance = NSAppearance(named: .darkAqua)
                    await expectTheme("night")
                    _ = try? await web.evaluateJavaScript("document.querySelector('.look-menu > button').click()")
                    try? await Task.sleep(nanoseconds: 200_000_000)
                    for name in ["prism", "paper"] {
                        _ = try? await web.evaluateJavaScript("document.querySelector('[data-choice=\(name)]').click()")
                        await expectTheme(name)
                    }
                    window.appearance = NSAppearance(named: .aqua)
                    try? await Task.sleep(nanoseconds: 220_000_000)
                    await expectTheme("paper")
                    _ = try? await web.evaluateJavaScript("document.querySelector('.look-check').click()")
                    await expectTheme("pine")
                    await expectBackground("document.querySelector('.scene')?.dataset.material==='silk'")
                    _ = try? await web.evaluateJavaScript("document.querySelector('[data-material-choice=ink]').click()")
                    await expectBackground("!!document.querySelector('.scene[data-material=ink] .scene-surface')")
                    _ = try? await web.evaluateJavaScript("document.querySelector('[data-backdrop-choice=lake]').click()")
                    await expectBackground("!!document.querySelector('.scene[data-material=lake] .scene-surface')")
                    _ = try? await web.evaluateJavaScript("document.querySelector('[data-backdrop-choice=dots]').click()")
                    await expectBackground("document.querySelector('.scene')?.dataset.backdrop==='dots'")
                    _ = try? await web.evaluateJavaScript("document.querySelector('[data-backdrop-choice=original]').click()")
                    await expectBackground("getComputedStyle(document.querySelector('.scene-art')).backgroundImage.includes('pine.png')")
                    _ = try? await web.evaluateJavaScript("document.querySelector('[data-backdrop-choice=vista]').click()")
                    await expectBackground("document.querySelector('.scene .vista-art')?.dataset.paint==='pine'")
                    print("PASS WebKit silk, ink, lake, illustrated canvas, dots and original artwork")
                    _ = try? await web.evaluateJavaScript("""
                        (()=>{
                          const canvas=document.createElement('canvas')
                          canvas.width=40
                          canvas.height=30
                          canvas.getContext('2d').fillRect(0,0,40,30)
                          canvas.toBlob(blob=>{
                            const data=new DataTransfer()
                            data.items.add(new File([blob],'local.png',{type:'image/png'}))
                            const field=document.querySelector('.look-panel input[type=file]')
                            field.files=data.files
                            field.dispatchEvent(new Event('change',{bubbles:true}))
                          })
                        })()
                    """)
                    func expectBackground(_ check: String) async {
                        for _ in 0..<60 {
                            if (try? await web.evaluateJavaScript(check) as? Bool) == true { return }
                            try? await Task.sleep(nanoseconds: 80_000_000)
                        }
                        print("WebKit could not apply the background", check)
                        exit(14)
                    }
                    await expectBackground("document.querySelector('.scene[data-custom] img')?.naturalWidth===40")
                    _ = try? await web.evaluateJavaScript("document.querySelector('.look-files button:nth-child(2)').click()")
                    await expectBackground("!document.querySelector('.scene[data-custom],.look-files button:nth-child(2)')")
                    print("PASS WebKit local background storage, display and removal")
                    _ = try? await web.evaluateJavaScript("document.querySelector('.look-menu > button').click()")
                    print("PASS WebKit light/dark appearance changes, manual themes and restoring auto")
                }
                if index<2 {
                    _ = try? await web.evaluateJavaScript("""
                        document.querySelector('article[data-project-root="false"]:not([data-codex-current])').click()
                    """)
                    try? await Task.sleep(nanoseconds: 220_000_000)
                }
                if index == 3 {
                    let steps = [
                      "document.querySelector('.context-control[data-state=ready]') && Array.from(document.querySelectorAll('.nav-folder')).find(n=>n.innerText.includes('虚构书展')).dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:92,clientY:212}))",
                      "Array.from(document.querySelectorAll('[role=menuitem]')).find(n=>n.innerText.includes('编辑项目')).click()",
                      "(()=>{const text=document.querySelector('dialog textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(text,'本期使用冷色调');text.dispatchEvent(new Event('input',{bubbles:true}))})()",
                      "document.querySelector('dialog form').requestSubmit()"
                    ]
                    for step in steps {
                        do { _ = try await web.evaluateJavaScript(step) }
                        catch { print("WebKit context fixture failed", step, error);exit(34) }
                        try? await Task.sleep(nanoseconds: 180_000_000)
                    }
                    _ = try? await web.evaluateJavaScript("""
                        document.querySelector('article[data-project-root="false"]:not([data-codex-current])')
                            .dispatchEvent(new MouseEvent('dblclick',{bubbles:true,detail:2}))
                    """)
                } else if index == 1 { window.requestReturn() }
                else { _ = try? await web.evaluateJavaScript("document.querySelector('button.native-back').click()") }
                for _ in 0..<20 where count == index {
                    try? await Task.sleep(nanoseconds: 100_000_000)
                }
                guard count == index+1 else { print("no return",index);exit(5) }
                if index == 3 {
                    guard submitted else { print("no context staged");exit(35) }
                    print("PASS private context bridge, exact thread id, Unicode project brief before native jump")
                }
            }
            print("PASS button, Cmd-W, ordinary return, direct double click to the exact native thread")
            exit(0)
        }
        withExtendedLifetime(window) { app.run() }
    }
}
