import CoreGraphics
import Foundation

enum Policy {
    static let hostApp = "com.openai.codex"
    static let origin = "http://127.0.0.1:43127"
    static let canvas = URL(string: origin + "/?codex=1&overlay=1")!

    static func isCanvas(_ url: URL?) -> Bool {
        url?.absoluteString == canvas.absoluteString
    }

    static func threadURL(_ id: String) -> URL? {
        guard let uuid = UUID(uuidString: id), uuid.uuidString.lowercased() == id.lowercased() else { return nil }
        return URL(string: "codex://threads/" + id.lowercased())
    }

    static func directThread(_ message: String, visit: String) -> URL? {
        guard !visit.isEmpty, message.utf8.count == 78,
              message.hasPrefix("open:" + visit + ":"), threadURL(visit) != nil else { return nil }
        return threadURL(String(message.suffix(36)))
    }

    static func contextCommand(_ message: String, visit: String) -> (String, String)? {
        guard message.utf8.count <= 150000, message.hasPrefix("ctx:" + visit + ":"),
              threadURL(visit) != nil else { return nil }
        let parts = message.components(separatedBy: ":")
        guard parts.count == 5, threadURL(parts[2]) != nil else { return nil }
        if parts[3] == "arm" {
            guard !parts[4].isEmpty, Data(base64Encoded: parts[4]) != nil else { return nil }
        } else if !["install","remove","status","clear"].contains(parts[3]) || !parts[4].isEmpty {
            return nil
        }
        return (parts[2], parts[3])
    }

    // No arguments, percent escapes, extra path components or general URL dispatch.
    static func isThread(_ url: URL?) -> Bool {
        guard let value = url?.absoluteString else { return false }
        return value.range(of: #"^codex://threads/[A-Za-z0-9_-]{1,128}\z"#,
                           options: .regularExpression) != nil
    }

    static func isExport(_ url: URL?) -> Bool {
        guard let text = url?.absoluteString else { return false }
        let prefix = "blob:" + origin + "/"
        return text.hasPrefix(prefix) && UUID(uuidString: String(text.dropFirst(prefix.count))) != nil
    }
}

// The host can extend underneath the Dock, span screens or reach one point
// above visibleFrame. Only the launcher should be clamped to the usable area.
struct HostFrames: Equatable {
    let canvas: CGRect
    let buttonArea: CGRect

    // CGWindow bounds use the upper-left corner of the primary display as origin.
    init?(_ bounds: CGRect, primaryTop: CGFloat, screens: [CGRect]) {
        let appKit = CGRect(x: bounds.minX, y: primaryTop - bounds.maxY,
                            width: bounds.width, height: bounds.height)
        // Small transient panels also have layer zero. Never put the canvas
        // on one of them, even if it briefly sits in front of the main window.
        let visible = screens.map { appKit.intersection($0) }
            .filter { !$0.isNull && $0.width >= 480 && $0.height >= 360 }
        guard let area = visible.max(by: { $0.width * $0.height < $1.width * $1.height }) else { return nil }
        canvas = appKit
        buttonArea = area
    }
}

struct Placement: Codable, Equatable {
    static let size = CGSize(width: 72, height: 32)
    var x: CGFloat = 1
    var y: CGFloat = 0.64

    // Store only the relative position in the space available for the button's origin.
    private static func travel(in frame: CGRect) -> CGRect {
        let inset = frame.insetBy(dx: 12, dy: 12)
        return CGRect(origin: inset.origin,
                      size: CGSize(width: max(1, inset.width - size.width),
                                   height: max(1, inset.height - size.height)))
    }

    private static func clamp(_ value: CGFloat) -> CGFloat { max(0, min(1, value)) }

    static func at(_ origin: CGPoint, in frame: CGRect) -> Placement {
        let t = travel(in: frame)
        return Placement(x: clamp((origin.x - t.minX) / t.width),
                         y: clamp((origin.y - t.minY) / t.height))
    }

    func rect(in frame: CGRect) -> CGRect {
        let t = Self.travel(in: frame)
        let origin = CGPoint(x: (t.minX + t.width * Self.clamp(x)).rounded(),
                             y: (t.minY + t.height * Self.clamp(y)).rounded())
        return CGRect(origin: origin, size: Self.size)
    }
}
