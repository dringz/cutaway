import AppKit
import CoreGraphics
import Foundation

// MARK: - Helpers

func color(_ hex: UInt32, alpha: CGFloat = 1.0) -> NSColor {
    let r = CGFloat((hex >> 16) & 0xFF) / 255.0
    let g = CGFloat((hex >> 8) & 0xFF) / 255.0
    let b = CGFloat(hex & 0xFF) / 255.0
    return NSColor(srgbRed: r, green: g, blue: b, alpha: alpha)
}

func makeBitmapContext(width: Int, height: Int) -> (NSBitmapImageRep, CGContext) {
    let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: width,
        pixelsHigh: height,
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .calibratedRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    )!
    rep.size = NSSize(width: width, height: height)
    let nsCtx = NSGraphicsContext(bitmapImageRep: rep)!
    NSGraphicsContext.current = nsCtx
    let ctx = nsCtx.cgContext
    ctx.setAllowsAntialiasing(true)
    ctx.setShouldAntialias(true)
    ctx.interpolationQuality = .high
    return (rep, ctx)
}

func savePNG(_ rep: NSBitmapImageRep, to path: String) throws {
    guard let data = rep.representation(using: .png, properties: [:]) else {
        throw NSError(domain: "MacAssets", code: 1, userInfo: [NSLocalizedDescriptionKey: "Failed to encode PNG"])
    }
    try data.write(to: URL(fileURLWithPath: path))
}

func loadCGImage(path: String) -> CGImage {
    guard let img = NSImage(contentsOfFile: path),
          let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
        fatalError("Failed to load image: \(path)")
    }
    return cg
}

/// Parses an SVG path string containing absolute M, L, H, V, C, Z commands into a CGPath
/// with Y flipped from SVG top-down (0..svgHeight) to CoreGraphics bottom-up coordinates.
func parseSVGPath(_ d: String, svgHeight: CGFloat) -> CGPath {
    let path = CGMutablePath()
    let chars = Array(d)
    var idx = 0
    let n = chars.count

    func skipWSAndCommas() {
        while idx < n && (chars[idx] == " " || chars[idx] == "\t" || chars[idx] == "\n" || chars[idx] == "\r" || chars[idx] == ",") {
            idx += 1
        }
    }

    func nextNumber() -> CGFloat {
        skipWSAndCommas()
        let start = idx
        if idx < n && (chars[idx] == "-" || chars[idx] == "+") { idx += 1 }
        var hasDot = false
        while idx < n {
            let c = chars[idx]
            if c.isNumber {
                idx += 1
            } else if c == "." && !hasDot {
                hasDot = true
                idx += 1
            } else if c == "e" || c == "E" {
                idx += 1
                if idx < n && (chars[idx] == "-" || chars[idx] == "+") { idx += 1 }
            } else {
                break
            }
        }
        let s = String(chars[start..<idx])
        return CGFloat(Double(s) ?? 0)
    }

    func peekIsNumber() -> Bool {
        skipWSAndCommas()
        guard idx < n else { return false }
        let c = chars[idx]
        return c.isNumber || c == "-" || c == "+" || c == "."
    }

    var cmd: Character = " "
    var curX: CGFloat = 0
    var curY: CGFloat = 0

    while idx < n {
        skipWSAndCommas()
        if idx >= n { break }
        let c = chars[idx]
        if c.isLetter {
            cmd = c
            idx += 1
        }
        switch cmd {
        case "M":
            let x = nextNumber()
            let y = nextNumber()
            path.move(to: CGPoint(x: x, y: svgHeight - y))
            curX = x; curY = y
            cmd = "L"
        case "L":
            let x = nextNumber()
            let y = nextNumber()
            path.addLine(to: CGPoint(x: x, y: svgHeight - y))
            curX = x; curY = y
        case "H":
            let x = nextNumber()
            path.addLine(to: CGPoint(x: x, y: svgHeight - curY))
            curX = x
        case "V":
            let y = nextNumber()
            path.addLine(to: CGPoint(x: curX, y: svgHeight - y))
            curY = y
        case "C":
            let x1 = nextNumber(), y1 = nextNumber()
            let x2 = nextNumber(), y2 = nextNumber()
            let x = nextNumber(), y = nextNumber()
            path.addCurve(
                to: CGPoint(x: x, y: svgHeight - y),
                control1: CGPoint(x: x1, y: svgHeight - y1),
                control2: CGPoint(x: x2, y: svgHeight - y2)
            )
            curX = x; curY = y
        case "Z", "z":
            path.closeSubpath()
        default:
            idx += 1
        }
        if cmd == "Z" || cmd == "z" { continue }
        if !peekIsNumber() { cmd = " " }
    }
    return path
}

func extractSVGPathD(from filePath: String) -> String {
    let text = try! String(contentsOfFile: filePath, encoding: .utf8)
    guard let rangeStart = text.range(of: "d=\""),
          let rangeEnd = text.range(of: "\"", range: rangeStart.upperBound..<text.endIndex) else {
        fatalError("Could not find path d attribute in \(filePath)")
    }
    return String(text[rangeStart.upperBound..<rangeEnd.lowerBound])
}

func drawRoundedRect(_ rect: CGRect, radius: CGFloat) -> CGPath {
    CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil)
}

func buildIcns(master1024: NSBitmapImageRep, outIcnsPath: String) throws {
    // Official Apple ICNS PNG chunk types (16px through 1024px @1x & @2x)
    let chunks: [(String, Int)] = [
        ("icp4", 16),
        ("icp5", 32),
        ("icp6", 64),
        ("ic07", 128),
        ("ic08", 256),
        ("ic09", 512),
        ("ic10", 1024),
        ("ic11", 32),
        ("ic12", 64),
        ("ic13", 256),
        ("ic14", 512),
    ]

    guard let masterCG = master1024.cgImage else { fatalError("No CGImage") }
    var pngCache: [Int: Data] = [:]
    var body = Data()

    for (fourCC, px) in chunks {
        let pngData: Data
        if let cached = pngCache[px] {
            pngData = cached
        } else {
            let (rep, ctx) = makeBitmapContext(width: px, height: px)
            ctx.interpolationQuality = .high
            ctx.draw(masterCG, in: CGRect(x: 0, y: 0, width: px, height: px))
            guard let data = rep.representation(using: .png, properties: [:]) else {
                throw NSError(domain: "MacAssets", code: 2, userInfo: [NSLocalizedDescriptionKey: "Failed to encode PNG \(px)"])
            }
            pngCache[px] = data
            pngData = data
        }

        body.append(contentsOf: fourCC.utf8)
        var chunkLen = UInt32(8 + pngData.count).bigEndian
        withUnsafeBytes(of: &chunkLen) { body.append(contentsOf: $0) }
        body.append(pngData)
    }

    var icns = Data()
    icns.append(contentsOf: "icns".utf8)
    var totalLen = UInt32(8 + body.count).bigEndian
    withUnsafeBytes(of: &totalLen) { icns.append(contentsOf: $0) }
    icns.append(body)

    try icns.write(to: URL(fileURLWithPath: outIcnsPath))
}

// MARK: - 1. Apple HIG macOS App Icon (1024x1024 with 824x824 safe grid + native shadow)

func renderMacAppIcon(sourceIcon: CGImage) -> NSBitmapImageRep {
    let size = 1024
    let (rep, ctx) = makeBitmapContext(width: size, height: size)

    // Apple HIG Big Sur+ icon body: 824x824 centered inside 1024x1024 (100px safe margin)
    let iconSize: CGFloat = 824
    let origin = (CGFloat(size) - iconSize) / 2.0
    let iconRect = CGRect(x: origin, y: origin, width: iconSize, height: iconSize)

    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -18), blur: 34, color: color(0x000000, alpha: 0.30).cgColor)
    ctx.draw(sourceIcon, in: iconRect)
    ctx.restoreGState()

    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -4), blur: 10, color: color(0x000000, alpha: 0.18).cgColor)
    ctx.draw(sourceIcon, in: iconRect)
    ctx.restoreGState()

    return rep
}

// MARK: - 2. Light Minimalist macOS Mounted Volume Icon (Apple silver-porcelain disk + Cutaway badge)

func renderDmgVolumeIcon(sourceIcon: CGImage) -> NSBitmapImageRep {
    let size = 1024
    let (rep, ctx) = makeBitmapContext(width: size, height: size)
    let cs = CGColorSpaceCreateDeviceRGB()

    let bodyRect = CGRect(x: 108, y: 120, width: 808, height: 784)
    let cornerR: CGFloat = 176
    let bodyPath = drawRoundedRect(bodyRect, radius: cornerR)

    // Soft ambient shadow
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -22), blur: 40, color: color(0x0F172A, alpha: 0.24).cgColor)
    ctx.setFillColor(color(0xE8ECF2).cgColor)
    ctx.addPath(bodyPath)
    ctx.fillPath()
    ctx.restoreGState()

    // Subtle metallic bottom edge lip
    let lipRect = CGRect(x: 108, y: 108, width: 808, height: 784)
    let lipPath = drawRoundedRect(lipRect, radius: cornerR)
    ctx.saveGState()
    ctx.addPath(lipPath)
    ctx.clip()
    let lipGrad = CGGradient(
        colorsSpace: cs,
        colors: [color(0xC9D0DC).cgColor, color(0xE2E7F0).cgColor, color(0xC4CCD8).cgColor] as CFArray,
        locations: [0.0, 0.5, 1.0]
    )!
    ctx.drawLinearGradient(lipGrad, start: CGPoint(x: 108, y: 500), end: CGPoint(x: 916, y: 500), options: [])
    ctx.restoreGState()

    // Main light porcelain-silver plate
    ctx.saveGState()
    ctx.addPath(bodyPath)
    ctx.clip()
    let plateGrad = CGGradient(
        colorsSpace: cs,
        colors: [color(0xFFFFFF).cgColor, color(0xF4F6FA).cgColor, color(0xE7EBF2).cgColor] as CFArray,
        locations: [0.0, 0.55, 1.0]
    )!
    ctx.drawLinearGradient(plateGrad, start: CGPoint(x: 512, y: 904), end: CGPoint(x: 512, y: 120), options: [])

    // Subtle bottom drive bezel band
    ctx.setFillColor(color(0xDDE2EC, alpha: 0.72).cgColor)
    ctx.fill(CGRect(x: 108, y: 120, width: 808, height: 104))
    ctx.setFillColor(color(0x0F172A, alpha: 0.08).cgColor)
    ctx.fill(CGRect(x: 108, y: 224, width: 808, height: 2))

    // Minimalist drive slot + cobalt accent dot
    ctx.setFillColor(color(0x0F172A, alpha: 0.16).cgColor)
    ctx.addPath(drawRoundedRect(CGRect(x: 244, y: 166, width: 112, height: 12), radius: 6))
    ctx.fillPath()

    ctx.setFillColor(color(0x525CEB, alpha: 0.90).cgColor)
    ctx.fillEllipse(in: CGRect(x: 748, y: 164, width: 16, height: 16))
    ctx.restoreGState()

    // Hairline rim highlight
    ctx.saveGState()
    ctx.addPath(drawRoundedRect(bodyRect.insetBy(dx: 1.5, dy: 1.5), radius: cornerR - 1.5))
    ctx.setStrokeColor(color(0x0F172A, alpha: 0.10).cgColor)
    ctx.setLineWidth(3)
    ctx.strokePath()
    ctx.restoreGState()

    // Elevated Cutaway brand squircle badge
    let badgeSize: CGFloat = 468
    let badgeRect = CGRect(
        x: (CGFloat(size) - badgeSize) / 2.0,
        y: 332,
        width: badgeSize,
        height: badgeSize
    )
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -18), blur: 36, color: color(0x0F172A, alpha: 0.24).cgColor)
    ctx.draw(sourceIcon, in: badgeRect)
    ctx.restoreGState()

    return rep
}

// MARK: - 3. Light Minimalist DMG Background matching https://dring.dev/cutaway
// Tokens from dring.dev/cutaway:
//   --surface-page:    #F7F8FA
//   --fg-primary:      #111318
//   --fg-muted:        #4D5463
//   --fg-soft:         #6C7484
//   --accent:          #525CEB
//   --border-hairline: rgba(15, 23, 42, 0.09)
//   Vertical hero grid rules: #111318 at 4%–5.5% opacity with top radial fade.

func renderDmgBackground(scale: CGFloat, sourceIcon: CGImage, wordmarkD: String) -> NSBitmapImageRep {
    let wPt: CGFloat = 620
    let hPt: CGFloat = 380
    let pxW = Int(wPt * scale)
    let pxH = Int(hPt * scale)

    let (rep, ctx) = makeBitmapContext(width: pxW, height: pxH)
    ctx.scaleBy(x: scale, y: scale)
    let cs = CGColorSpaceCreateDeviceRGB()

    // CoreGraphics origin is BOTTOM-LEFT (y=0 bottom, y=380 top).
    // Finder dmg.contents coordinates (TOP-LEFT):
    //   Cutaway.app:  (170, 186) -> CG y = 380 - 186 = 194
    //   Applications: (450, 186) -> CG y = 380 - 186 = 194

    // 1. Clean gallery-paper off-white canvas (#F7F8FA)
    ctx.setFillColor(color(0xF7F8FA).cgColor)
    ctx.fill(CGRect(x: 0, y: 0, width: wPt, height: hPt))

    // 2. Signature dring.dev/cutaway architectural vertical hairline rules with soft radial fade
    let vLines: [(CGFloat, CGFloat)] = [
        (78, 0.045),
        (194, 0.045),
        (310, 0.038),
        (426, 0.045),
        (542, 0.045),
    ]
    for (lx, maxAlpha) in vLines {
        ctx.saveGState()
        let lineRect = CGRect(x: lx, y: 0, width: 1.0, height: hPt)
        ctx.clip(to: lineRect)
        let lineGrad = CGGradient(
            colorsSpace: cs,
            colors: [
                color(0x111318, alpha: 0.0).cgColor,
                color(0x111318, alpha: maxAlpha).cgColor,
                color(0x111318, alpha: maxAlpha * 0.7).cgColor,
                color(0x111318, alpha: 0.0).cgColor,
            ] as CFArray,
            locations: [0.0, 0.25, 0.72, 1.0]
        )!
        ctx.drawLinearGradient(
            lineGrad,
            start: CGPoint(x: lx, y: 0),
            end: CGPoint(x: lx, y: hPt),
            options: []
        )
        ctx.restoreGState()
    }

    // 3. Minimalist top brand lockup (matching dring.dev/cutaway header: small icon + Cutaway wordmark)
    let wmPath = parseSVGPath(wordmarkD, svgHeight: 67.0)
    let wmTargetW: CGFloat = 92.0
    let wmScale = wmTargetW / 298.0
    let wmTargetH = 67.0 * wmScale // ~20.7pt
    let markSize: CGFloat = 22.0
    let lockupGap: CGFloat = 9.0
    let totalLockupW = markSize + lockupGap + wmTargetW
    let lockupX = (wPt - totalLockupW) / 2.0
    let lockupCenterY = hPt - 48.0 // top-down y = 48

    // Brand mark
    ctx.saveGState()
    let markRect = CGRect(x: lockupX, y: lockupCenterY - markSize / 2.0, width: markSize, height: markSize)
    ctx.draw(sourceIcon, in: markRect)
    ctx.restoreGState()

    // Crisp near-black Cutaway wordmark (#111318)
    // Note: SVG cap height sits around y=0..52 (with descender of 'y' down to 67), so visually center cap height
    let wmY = lockupCenterY - wmTargetH / 2.0 - 1.8
    ctx.saveGState()
    ctx.translateBy(x: lockupX + markSize + lockupGap, y: wmY)
    ctx.scaleBy(x: wmScale, y: wmScale)
    ctx.setFillColor(color(0x111318).cgColor)
    ctx.addPath(wmPath)
    ctx.fillPath()
    ctx.restoreGState()

    // 4. Clean minimalist directional arrow (→) centered between Cutaway.app (x=170) and Applications (x=450)
    let arrowCenterX: CGFloat = wPt / 2.0 // 310
    let arrowY: CGFloat = hPt - 186.0     // 194 (aligned with icon centers)
    ctx.saveGState()
    ctx.setStrokeColor(color(0x525CEB, alpha: 0.72).cgColor)
    ctx.setLineWidth(1.75)
    ctx.setLineCap(.round)
    ctx.setLineJoin(.round)

    // Shaft
    ctx.move(to: CGPoint(x: arrowCenterX - 18, y: arrowY))
    ctx.addLine(to: CGPoint(x: arrowCenterX + 16, y: arrowY))
    // Arrowhead
    ctx.move(to: CGPoint(x: arrowCenterX + 9, y: arrowY + 7))
    ctx.addLine(to: CGPoint(x: arrowCenterX + 16.5, y: arrowY))
    ctx.addLine(to: CGPoint(x: arrowCenterX + 9, y: arrowY - 7))
    ctx.strokePath()
    ctx.restoreGState()

    // 5. Restrained editorial instruction at bottom (--fg-soft #6C7484)
    let caption = "Drag Cutaway into Applications to install"
    let captionAttrs: [NSAttributedString.Key: Any] = [
        .font: NSFont.systemFont(ofSize: 11.5, weight: .regular),
        .foregroundColor: color(0x6C7484),
        .kern: 0.1 as NSNumber,
    ]
    let captionStr = NSAttributedString(string: caption, attributes: captionAttrs)
    let captionSize = captionStr.size()
    captionStr.draw(at: CGPoint(x: (wPt - captionSize.width) / 2.0, y: 34.0))

    return rep
}

// MARK: - Main

let args = CommandLine.arguments
guard args.count >= 2 else {
    fputs("Usage: generate-mac-assets.swift <projectRoot>\n", stderr)
    exit(1)
}
let root = args[1]
let buildDir = (root as NSString).appendingPathComponent("build")
let srcIconPath = (buildDir as NSString).appendingPathComponent("icon.png")
let wordmarkSvgPath = (root as NSString).appendingPathComponent("client/src/assets/brand/cutaway-text-logo.svg")

let sourceIcon = loadCGImage(path: srcIconPath)
let wordmarkD = extractSVGPathD(from: wordmarkSvgPath)

// 1. macOS App Icon (.icns)
let appIcon1024 = renderMacAppIcon(sourceIcon: sourceIcon)
try! buildIcns(master1024: appIcon1024, outIcnsPath: (buildDir as NSString).appendingPathComponent("icon.icns"))
print("[mac-assets] Generated build/icon.icns")

// 2. Light Minimalist macOS Mounted Volume Icon (.icns)
let dmgIcon1024 = renderDmgVolumeIcon(sourceIcon: sourceIcon)
try! buildIcns(master1024: dmgIcon1024, outIcnsPath: (buildDir as NSString).appendingPathComponent("dmg-icon.icns"))
print("[mac-assets] Generated build/dmg-icon.icns")

// 3. Light Minimalist DMG Background @1x (620x380) and @2x (1240x760)
let bg1x = renderDmgBackground(scale: 1.0, sourceIcon: sourceIcon, wordmarkD: wordmarkD)
try! savePNG(bg1x, to: (buildDir as NSString).appendingPathComponent("dmg-background.png"))
let bg2x = renderDmgBackground(scale: 2.0, sourceIcon: sourceIcon, wordmarkD: wordmarkD)
try! savePNG(bg2x, to: (buildDir as NSString).appendingPathComponent("dmg-background@2x.png"))
print("[mac-assets] Generated build/dmg-background.png (620x380) and build/dmg-background@2x.png (1240x760)")
