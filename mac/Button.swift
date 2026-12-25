import AppKit

// The panel accepts a click without first activating this helper over Codex.
final class ButtonPanel: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }

    let button = CanvasButton(frame: CGRect(origin: .zero, size: Placement.size))

    init() {
        super.init(contentRect: button.frame, styleMask: [.borderless, .nonactivatingPanel],
                   backing: .buffered, defer: true)
        isOpaque = false
        backgroundColor = .clear
        hasShadow = true
        level = .floating
        hidesOnDeactivate = false
        isRestorable = false
        isReleasedWhenClosed = false
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle, .transient]
        contentView = button
    }
}

final class CanvasButton: NSView {
    var onClick: (() -> Void)?
    var onDrag: ((CGPoint, Bool) -> Void)?
    private var hover = false
    private var start: (point: CGPoint, origin: CGPoint)?
    private var dragging = false

    override init(frame: NSRect) {
        super.init(frame: frame)
        toolTip = "打开叙图画布 · 拖动可调整位置"
        setAccessibilityElement(true)
        setAccessibilityRole(.button)
        setAccessibilityLabel("打开叙图画布")
        addTrackingArea(NSTrackingArea(rect: .zero, options: [.inVisibleRect, .activeAlways,
                        .mouseEnteredAndExited], owner: self, userInfo: nil))
    }

    required init?(coder: NSCoder) { nil }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func accessibilityPerformPress() -> Bool { onClick?(); return true }
    override func resetCursorRects() { addCursorRect(bounds, cursor: .pointingHand) }
    override func mouseEntered(with event: NSEvent) { hover = true; needsDisplay = true }
    override func mouseExited(with event: NSEvent) { hover = false; needsDisplay = true }

    override func mouseDown(with event: NSEvent) {
        guard let window else { return }
        start = (NSEvent.mouseLocation, window.frame.origin)
        dragging = false
        needsDisplay = true
    }

    private func move(final: Bool) {
        guard let start else { return }
        let point = NSEvent.mouseLocation
        let dx = point.x - start.point.x, dy = point.y - start.point.y
        guard dragging || hypot(dx, dy) >= 4 else { return }
        dragging = true
        onDrag?(CGPoint(x: start.origin.x + dx, y: start.origin.y + dy), final)
    }

    override func mouseDragged(with event: NSEvent) { move(final: false) }
    override func mouseUp(with event: NSEvent) {
        guard start != nil else { return }
        move(final: true)
        start = nil
        needsDisplay = true
        if !dragging { onClick?() }
    }

    // Match the three connected squares of public/mark.svg at menu-bar and button sizes.
    static func mark(at origin: CGPoint, color: NSColor) {
        let link = NSBezierPath()
        link.move(to: CGPoint(x: origin.x + 4, y: origin.y + 3))
        link.line(to: CGPoint(x: origin.x + 12, y: origin.y + 7))
        link.line(to: CGPoint(x: origin.x + 4, y: origin.y + 11))
        link.lineWidth = 1.4
        color.set()
        link.stroke()
        for (x, y) in [(0, 0), (0, 9), (10, 4.5)] as [(CGFloat, CGFloat)] {
            let box = NSRect(x: origin.x + x, y: origin.y + y, width: 5, height: 5)
            NSBezierPath(roundedRect: box, xRadius: 0.8, yRadius: 0.8).fill()
        }
    }

    override func draw(_ dirtyRect: NSRect) {
        let active = start != nil || hover
        let pill = NSBezierPath(roundedRect: bounds.insetBy(dx: 0.5, dy: 0.5), xRadius: 15.5, yRadius: 15.5)
        (active ? NSColor.labelColor : NSColor.windowBackgroundColor).setFill()
        pill.fill()
        NSColor.separatorColor.setStroke()
        pill.stroke()
        let ink = active ? NSColor.windowBackgroundColor : NSColor.labelColor
        Self.mark(at: CGPoint(x: 13, y: 9), color: ink)
        let attrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: 13, weight: .semibold), .foregroundColor: ink
        ]
        let title = "画布" as NSString
        let y = (bounds.height - title.size(withAttributes: attrs).height) / 2
        title.draw(at: CGPoint(x: 34, y: y.rounded()), withAttributes: attrs)
    }
}
