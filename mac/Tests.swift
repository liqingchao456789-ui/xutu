import CoreGraphics
import Foundation
import SQLite3

// No AppKit session, service, real windows, preferences or application data.
@main
struct RulesTests {
    static func main() throws {
        try testDesktopRoute()
        let one = CGRect(x: 0, y: 0, width: 1600, height: 900)
        let two = CGRect(x: -1280, y: 100, width: 1280, height: 800)
        let cg = CGRect(x: 10, y: 30, width: 1200, height: 700)
        let normal = HostFrames(cg, primaryTop: 900, screens: [one, two])!
        let visible = normal.buttonArea
        precondition(normal.canvas == visible)
        let transient = CGRect(x: 34, y: 42, width: 290, height: 221)
        precondition(HostFrames(transient, primaryTop: 900, screens: [one]) == nil)
        let main = [transient, cg].compactMap { HostFrames($0, primaryTop: 900, screens: [one]) }.first
        precondition(main == normal)
        precondition(visible == CGRect(x: 10, y: 170, width: 1200, height: 700))
        let moved = cg.offsetBy(dx: -1300, dy: 0)
        let left = HostFrames(moved, primaryTop: 900, screens: [one, two])!
        precondition(left.canvas == visible.offsetBy(dx: -1300, dy: 0))
        let second = left.buttonArea
        precondition(second.minX == two.minX && second.width == 1190)
        precondition(HostFrames(moved, primaryTop: 900, screens: [one]) == nil)
        let spanning = HostFrames(cg.offsetBy(dx: -510, dy: 0), primaryTop: 900, screens: [one, two])!
        precondition(spanning.canvas == visible.offsetBy(dx: -510, dy: 0))
        precondition(spanning.buttonArea.width == 700)
        let host = CGRect(x: 0, y: 33, width: 1512, height: 949)
        for safe in [CGRect(x: 46, y: 0, width: 1466, height: 948),
                     CGRect(x: 0, y: 0, width: 1466, height: 948),
                     CGRect(x: 0, y: 54, width: 1512, height: 894)] {
            let maximized = HostFrames(host, primaryTop: 982, screens: [safe])!
            precondition(maximized.canvas == CGRect(x: 0, y: 0, width: 1512, height: 949))
            precondition(maximized.buttonArea == safe)
            precondition(safe.contains(Placement().rect(in: maximized.buttonArea)))
        }
        let full = HostFrames(CGRect(origin: .zero, size: one.size), primaryTop: 900, screens: [one])!
        precondition(full.canvas == one && full.buttonArea == one)
        print("PASS complete host frame with Dock left/right/bottom, screen changes, spanning and fullscreen")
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

    static func testDesktopRoute() throws {
        let id = "01234567-89ab-7def-8123-456789abcdef"
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        var db: OpaquePointer?
        defer { sqlite3_close(db); try? FileManager.default.removeItem(at: file) }
        precondition(DesktopRoute.read(file) == nil)
        precondition(!FileManager.default.fileExists(atPath: file.path))
        precondition(sqlite3_open(file.path, &db) == SQLITE_OK)
        func run(_ sql: String) { precondition(sqlite3_exec(db, sql, nil, nil, nil) == SQLITE_OK) }
        run("CREATE TABLE settings(scope TEXT, key TEXT, value TEXT)")
        run("INSERT INTO settings VALUES ('a','other','{\"route\":\"/local/\(id)\"}')")
        precondition(DesktopRoute.read(file) == nil)
        run("INSERT INTO settings VALUES ('a','desktop-last-route-v1','{\"route\":\"/local/\(id)\"}')")
        precondition(DesktopRoute.read(file) == id)
        precondition(Policy.threadURL(id)?.absoluteString == "codex://threads/" + id)
        let visit = UUID().uuidString.lowercased()
        let request = "open:" + visit + ":" + id
        precondition(Policy.directThread(request, visit: visit) == Policy.threadURL(id))
        precondition(Policy.directThread(request, visit: id) == nil)
        precondition(Policy.directThread(request+"?extra", visit: visit) == nil)
        precondition(Policy.directThread("open:"+visit+":https://example.com", visit: visit) == nil)
        let ask = "ctx:"+visit+":"+id+":"
        precondition(Policy.contextCommand(ask+"status:", visit: visit)?.0 == id)
        precondition(Policy.contextCommand(ask+"arm:e30=", visit: visit)?.1 == "arm")
        precondition(Policy.contextCommand(ask+"remove:", visit: id) == nil)
        precondition(Policy.contextCommand(ask+"install:some-path", visit: visit) == nil)
        precondition(Policy.contextCommand(ask+"arm:e30=\n", visit: visit) == nil)
        precondition(Policy.contextCommand(ask+"visit:", visit: visit) == nil)
        precondition(Policy.contextCommand("opened:"+visit+":"+id, visit: visit) == nil)
        run("INSERT INTO settings SELECT 'b',key,value FROM settings WHERE key='desktop-last-route-v1'")
        precondition(DesktopRoute.read(file) == nil)
        run("DELETE FROM settings WHERE scope='b'")
        for bad in ["/local/new", "/cloud/"+id, "/local/"+id+"?foo", "/local/"+id+"/more", "/local/../"+id] {
            run("UPDATE settings SET value='{\"route\":\"\(bad)\"}'")
            precondition(DesktopRoute.read(file) == nil)
        }
        run("UPDATE settings SET value='broken'")
        precondition(DesktopRoute.read(file) == nil)
        print("PASS read-only desktop route, UUID validation, ambiguous and missing settings")
    }
}
