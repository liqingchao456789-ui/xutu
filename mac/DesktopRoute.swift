import Foundation
import SQLite3

// Desktop versions that persist the current chat expose a single local route.
// Only read that route, on entry. Never look at messages or infer a thread
// from activity time, busy state or a potentially non-unique display title.
enum DesktopRoute {
    static func current() -> String? {
        let environment = ProcessInfo.processInfo.environment
        let home = environment["CODEX_HOME"].flatMap {
            $0.hasPrefix("/") ? URL(fileURLWithPath: $0, isDirectory: true) : nil
        } ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".codex")
        return read(home.appendingPathComponent(".codex-global-state.sqlite"))
    }

    static func read(_ file: URL) -> String? {
        var db: OpaquePointer?
        defer { if let db { sqlite3_close(db) } }
        guard sqlite3_open_v2(file.path, &db, SQLITE_OPEN_READONLY | SQLITE_OPEN_NOMUTEX, nil) == SQLITE_OK,
              let db, sqlite3_db_readonly(db, "main") == 1 else { return nil }
        sqlite3_busy_timeout(db, 40)
        sqlite3_exec(db, "PRAGMA trusted_schema = OFF", nil, nil, nil)
        let query = """
            SELECT CASE WHEN length(value) <= 8192 AND json_valid(value)
                        THEN json_extract(value, '$.route') END
              FROM settings WHERE key = 'desktop-last-route-v1' LIMIT 2
            """
        var stmt: OpaquePointer?
        defer { if let stmt { sqlite3_finalize(stmt) } }
        guard sqlite3_prepare_v2(db, query, -1, &stmt, nil) == SQLITE_OK,
              sqlite3_step(stmt) == SQLITE_ROW, sqlite3_column_type(stmt, 0) == SQLITE_TEXT,
              let text = sqlite3_column_text(stmt, 0) else { return nil }
        let length = Int(sqlite3_column_bytes(stmt, 0))
        let route = String(decoding: UnsafeBufferPointer(start: text, count: length), as: UTF8.self)
        // Two different account scopes are not a reliable indication of the foreground chat.
        guard sqlite3_step(stmt) == SQLITE_DONE, route.hasPrefix("/local/") else { return nil }
        let id = String(route.dropFirst("/local/".count))
        return Policy.threadURL(id) != nil ? id.lowercased() : nil
    }
}
