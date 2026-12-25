import CoreGraphics
import Foundation

// No AppKit session, service, real windows, preferences or application data.
@main
struct RulesTests {
    static func main() throws {
        let one = CGRect(x: 0, y: 0, width: 1600, height: 900)
        let two = CGRect(x: -1280, y: 100, width: 1280, height: 800)
        let cg = CGRect(x: 10, y: 30, width: 1200, height: 700)
        let visible = Placement.visibleFrame(cg, primaryTop: 900, screens: [one, two])!
        let transient = CGRect(x: 34, y: 42, width: 290, height: 221)
        precondition(Placement.visibleFrame(transient, primaryTop: 900, screens: [one]) == nil)
        let main = [transient, cg].compactMap { Placement.visibleFrame($0, primaryTop: 900, screens: [one]) }.first
        precondition(main == visible)
        precondition(visible == CGRect(x: 10, y: 170, width: 1200, height: 700))
        let moved = cg.offsetBy(dx: -1300, dy: 0)
        let second = Placement.visibleFrame(moved, primaryTop: 900, screens: [one, two])!
        precondition(second.minX == two.minX && second.width == 1190)
        precondition(Placement.visibleFrame(moved, primaryTop: 900, screens: [one]) == nil)
        let topLeft = Placement.at(CGPoint(x: -2000, y: 1700), in: visible)
        precondition(topLeft == Placement(x: 0, y: 1))
        let encoded = try JSONEncoder().encode(topLeft)
        let saved = try JSONDecoder().decode(Placement.self, from: encoded)
        precondition(saved.rect(in: second).minX == second.minX + 12)
        precondition(saved.rect(in: second).maxY == second.maxY - 12)
        precondition(Placement().rect(in: visible).maxX == visible.maxX - 12)
        precondition(Policy.isCanvas(URL(string: "http://127.0.0.1:43127/?codex=1&overlay=1")))
        precondition(Policy.isThread(URL(string: "codex://threads/00000000-0000-0000-0000-000000000001")))
        precondition(Policy.isExport(URL(string: "blob:http://127.0.0.1:43127/00000000-0000-0000-0000-000000000001")))
        for raw in ["https://127.0.0.1:43127/", "http://127.0.0.1:43127/?codex=1&overlay=1#close",
                    "https://example.invalid", "file:///tmp", "javascript:close()", "codex://threads/",
                    "codex://threads/abc?cmd=whatever", "codex://threads/abc/#more", "codex://threads/%2E%2E",
                    "codex://threads@anything/abc", "codex://threads/../x", "codex://run/anything",
                    "blob:http://localhost:43127/00000000-0000-0000-0000-000000000001"] {
            let url = URL(string: raw)
            precondition(!Policy.isCanvas(url) && !Policy.isThread(url) && !Policy.isExport(url), raw)
        }
        print("PASS button geometry, relative position, local page and thread link policy")
    }
}
