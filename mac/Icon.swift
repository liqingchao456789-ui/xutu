// Build-time vector drawing of the same three connected nodes as the menu item.
import CoreGraphics
import Foundation
import ImageIO

@main
struct MakeIcon {
    static func chunk(_ type: String, _ payload: Data) -> Data {
        var result = Data(type.utf8)
        var length = UInt32(payload.count + 8).bigEndian
        withUnsafeBytes(of: &length) { result.append(contentsOf: $0) }
        result.append(payload)
        return result
    }

    static func main() throws {
        let file = URL(fileURLWithPath: CommandLine.arguments[1])
        var images = Data()
        // ICNS PNG representations for 1x and 2x displays.
        for (pixels, tag) in [(16, "icp4"), (32, "ic11"), (32, "icp5"), (64, "ic12"),
                              (128, "ic07"), (256, "ic13"), (256, "ic08"), (512, "ic14"),
                              (512, "ic09"), (1024, "ic10")] {
            let context = CGContext(data: nil, width: pixels, height: pixels, bitsPerComponent: 8,
                                    bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
            let unit = CGFloat(pixels) / 1024
            context.scaleBy(x: unit, y: unit)

            func tile(_ x: CGFloat, _ y: CGFloat, _ side: CGFloat, _ r: CGFloat) {
                let box = CGRect(x: x, y: y, width: side, height: side)
                context.addPath(CGPath(roundedRect: box, cornerWidth: r, cornerHeight: r, transform: nil))
                context.fillPath()
            }
            context.saveGState()
            context.setShadow(offset: CGSize(width: 0, height: -9 * unit), blur: 16 * unit,
                              color: CGColor(gray: 0, alpha: 0.24))
            context.setFillColor(red: 0.97, green: 0.97, blue: 0.96, alpha: 1)
            tile(100, 100, 824, 182)
            context.restoreGState()
            context.setFillColor(red: 0.085, green: 0.09, blue: 0.10, alpha: 1)
            context.setStrokeColor(red: 0.085, green: 0.09, blue: 0.10, alpha: 1)
            context.setLineWidth(48)
            context.move(to: CGPoint(x: 350, y: 362))
            context.addLine(to: CGPoint(x: 680, y: 512))
            context.addLine(to: CGPoint(x: 350, y: 662))
            context.strokePath()
            tile(246, 266, 192, 28)
            tile(246, 566, 192, 28)
            tile(586, 416, 192, 28)

            let data = NSMutableData()
            let destination = CGImageDestinationCreateWithData(data, "public.png" as CFString, 1, nil)!
            CGImageDestinationAddImage(destination, context.makeImage()!, nil)
            precondition(CGImageDestinationFinalize(destination))
            images.append(chunk(tag, data as Data))
        }
        let icon = chunk("icns", images)
        let source = CGImageSourceCreateWithData(icon as CFData, nil)!
        precondition(CGImageSourceGetCount(source) >= 5 && CGImageSourceCreateImageAtIndex(source, 0, nil) != nil)
        try icon.write(to: file)
    }
}
