// Draws the app icon: a black disc opened by one curved cut, on warm off-white, on
// Apple's icon grid (the tile is 824 of 1024). Every size is drawn on its own, and
// 32 px and below get a simpler drawing: larger mark, wider cut, stronger edge.
// Usage: swift render-icon.swift <folder.iconset>    or    swift render-icon.swift <out.png> [px]
import AppKit

// MARK-BODY: main.swift has a copy of these lines (menu bar), t_app_icon.py compares them
// Three circles of one radius, in the icon's 1024 units, y down: the disc, then the cut's two edges.
func hermesMark(small: Bool) -> CGPath {
    let r: CGFloat = small ? 234 : 180
    let arcs: [(CGFloat, CGFloat, CGFloat, CGFloat, Bool)] = small
        ? [(512, 512, 165.198, 119.832, false), (396.495, 480.992, 90.222, -33.002, true), (358.776, 349.463, 0.998, 108.182, false)]
        : [(512, 516, 161.388, 125.594, false), (433.445, 484.289, 98.374, -35.999, true), (400.821, 403.537, -7.999, 109.273, false)]
    let p = CGMutablePath()
    for (x, y, from, to, back) in arcs {
        p.addArc(center: CGPoint(x: x, y: y), radius: r, startAngle: from * .pi / 180, endAngle: to * .pi / 180, clockwise: back)
    }
    p.closeSubpath()
    return p
}
// END MARK-BODY

let rgb = CGColorSpace(name: CGColorSpace.sRGB)!
func color(_ hex: Int, _ alpha: CGFloat = 1) -> CGColor {
    CGColor(colorSpace: rgb, components: [CGFloat(hex >> 16 & 255) / 255, CGFloat(hex >> 8 & 255) / 255, CGFloat(hex & 255) / 255, alpha])!
}
func gradient(_ stops: [(CGFloat, CGColor)]) -> CGGradient {
    CGGradient(colorsSpace: rgb, colors: stops.map { $0.1 } as CFArray, locations: stops.map { $0.0 })!
}

func icon(_ px: Int) -> Data {
    let small = px <= 32
    let ctx = CGContext(data: nil, width: px, height: px, bitsPerComponent: 8, bytesPerRow: 0, space: rgb,
                        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    let k = CGFloat(px) / 1024
    ctx.translateBy(x: 0, y: CGFloat(px)); ctx.scaleBy(x: k, y: -k)
    func rounded(_ inset: CGFloat) -> CGPath {
        let side = 824 - 2 * inset
        return CGPath(roundedRect: CGRect(x: 100 + inset, y: 100 + inset, width: side, height: side),
                      cornerWidth: 185 - inset, cornerHeight: 185 - inset, transform: nil)
    }
    let top = CGPoint(x: 0, y: 100), foot = CGPoint(x: 0, y: 924)
    let edge: CGFloat = small ? 12 : 4

    ctx.saveGState()                                   // the ground, and one quiet light from the top left
    ctx.addPath(rounded(0)); ctx.clip()
    ctx.drawLinearGradient(gradient([(0, color(0xFBFAF7)), (1, color(0xECEAE4))]), start: top, end: foot, options: [])
    let lamp = CGPoint(x: 250, y: 60)
    ctx.drawRadialGradient(gradient([(0, color(0xFFFFFF, 0.95)), (0.5, color(0xFFFFFF, 0.38)), (1, color(0xFFFFFF, 0))]),
                           startCenter: lamp, startRadius: 0, endCenter: lamp, endRadius: 860, options: [])
    ctx.restoreGState()

    ctx.setFillColor(color(0x171717))
    ctx.addPath(hermesMark(small: small)); ctx.fillPath()

    ctx.addPath(rounded(edge / 2)); ctx.setLineWidth(edge)   // a thin edge, so the tile holds on white
    ctx.replacePathWithStrokedPath(); ctx.clip()
    ctx.drawLinearGradient(gradient([(0, color(0, small ? 0.08 : 0.06)), (1, color(0, small ? 0.24 : 0.14))]), start: top, end: foot, options: [])
    return NSBitmapImageRep(cgImage: ctx.makeImage()!).representation(using: .png, properties: [:])!
}

let args = CommandLine.arguments
guard args.count > 1 else { fatalError("usage: render-icon.swift <folder.iconset> | <out.png> [px]") }
let out = URL(fileURLWithPath: args[1])
if out.pathExtension == "iconset" {
    try! FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
    for pt in [16, 32, 128, 256, 512] {
        try! icon(pt).write(to: out.appendingPathComponent("icon_\(pt)x\(pt).png"))
        try! icon(pt * 2).write(to: out.appendingPathComponent("icon_\(pt)x\(pt)@2x.png"))
    }
} else {
    try! icon(args.count > 2 ? Int(args[2])! : 1024).write(to: out)
}
print("wrote \(out.path)")
