#!/usr/bin/env swift
// Renders images/social-preview.png, the 1280x640 picture GitHub shows when the repository is shared
// (Settings > General > Social preview) and the README can show. Opaque, no alpha.
// It matches the App Store header asset that the Lungan repository's scripts/make-header-asset.swift
// draws: the Ink theme's background, the icon, "Lungan" in Avenir Next Bold in the Paper color, and
// "Keep your place." in Avenir Next Regular in the dark accent, with a faint prompter line either side.
// Usage: swift scripts/make-social-preview.swift <icon-1024.png> <output.png> [--guides]
// <icon-1024.png> is the app icon exported at 1024x1024 from Icon Composer (images/lungan_icon.png).
// --guides draws the 40 px border GitHub may crop (for checking only; never upload that one).
// Needs macOS (Core Text and the system's Avenir Next).
import CoreGraphics
import CoreText
import Foundation
import ImageIO
import UniformTypeIdentifiers

let args = Array(CommandLine.arguments.dropFirst())
let paths = args.filter { $0 != "--guides" }
guard paths.count == 2 else {
    FileHandle.standardError.write(Data("Usage: make-social-preview.swift <icon-1024.png> <output.png> [--guides]\n".utf8))
    exit(2)
}
let iconURL = URL(fileURLWithPath: paths[0])
let outURL = URL(fileURLWithPath: paths[1])
let guides = args.contains("--guides")

guard let iconSource = CGImageSourceCreateWithURL(iconURL as CFURL, nil),
      let icon = CGImageSourceCreateImageAtIndex(iconSource, 0, nil) else {
    FileHandle.standardError.write(Data("Cannot read icon: \(iconURL.path)\n".utf8))
    exit(1)
}
guard icon.width == 1024, icon.height == 1024 else {
    FileHandle.standardError.write(Data("The icon is \(icon.width)x\(icon.height), expected 1024x1024.\n".utf8))
    exit(1)
}

let width = 1280, height = 640
let name = "Lungan"
let phrase = "Keep your place."
let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!

func rgb(_ hex: UInt32, _ alpha: CGFloat = 1) -> CGColor {
    CGColor(
        colorSpace: sRGB,
        components: [
            CGFloat((hex >> 16) & 0xFF) / 255, CGFloat((hex >> 8) & 0xFF) / 255, CGFloat(hex & 0xFF) / 255, alpha,
        ]
    )!
}

let background = rgb(0x1C1915) // the Ink theme's background
let accent = 0x2DA49F as UInt32 // the dark accent, teal
let paper = rgb(0xF6F1E7) // the Ink theme's text
let nameFont = "AvenirNext-Bold"
let phraseFont = "AvenirNext-Regular"

func font(_ postScriptName: String, _ size: CGFloat) -> CTFont {
    let f = CTFontCreateWithName(postScriptName as CFString, size, nil)
    let actual = CTFontCopyPostScriptName(f) as String
    guard actual == postScriptName else {
        FileHandle.standardError.write(Data("Font \(postScriptName) is not installed (got \(actual)).\n".utf8))
        exit(1)
    }
    return f
}

func line(_ text: String, _ font: CTFont, _ color: CGColor, kern: CGFloat = 0) -> CTLine {
    let attributes: [NSAttributedString.Key: Any] = [
        NSAttributedString.Key(kCTFontAttributeName as String): font,
        NSAttributedString.Key(kCTForegroundColorAttributeName as String): color,
        NSAttributedString.Key(kCTKernAttributeName as String): kern,
    ]
    return CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: attributes))
}

/// Typographic width and ascent/descent of a line.
func metrics(_ l: CTLine) -> (width: CGFloat, ascent: CGFloat, descent: CGFloat) {
    var ascent: CGFloat = 0, descent: CGFloat = 0, leading: CGFloat = 0
    let width = CGFloat(CTLineGetTypographicBounds(l, &ascent, &descent, &leading))
    return (width, ascent, descent)
}

/// Draws a line with its baseline at y (CoreGraphics coordinates, origin bottom-left).
func draw(_ l: CTLine, x: CGFloat, baseline y: CGFloat, in ctx: CGContext) {
    ctx.textPosition = CGPoint(x: x, y: y)
    CTLineDraw(l, ctx)
}

guard let ctx = CGContext(
    data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
    space: sRGB, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
) else {
    FileHandle.standardError.write(Data("Cannot make the drawing context.\n".utf8))
    exit(1)
}
let w = CGFloat(width), h = CGFloat(height)

// GitHub may crop about 40 px at each edge; the key art stays well inside that.
let crop = CGRect(x: 40, y: 40, width: w - 80, height: h - 80)
let box = CGRect(x: 120, y: 150, width: w - 240, height: h - 300)

// Background: Ink, with a soft glow behind the key art.
ctx.setFillColor(background)
ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
let glow = CGGradient(colorsSpace: sRGB, colors: [rgb(accent, 0.16), rgb(accent, 0)] as CFArray, locations: [0, 1])!
let glowCenter = CGPoint(x: box.midX, y: box.midY)
ctx.drawRadialGradient(glow, startCenter: glowCenter, startRadius: 0, endCenter: glowCenter,
                       endRadius: box.width * 0.75, options: [])

// Key art: icon left, name and phrase right, the group centred in the box.
let iconSide = box.height
let gap = iconSide * 0.14
var nameSize = iconSide * 0.40
var phraseSize = iconSide * 0.15
var nameLine = line(name, font(nameFont, nameSize), paper, kern: nameSize * 0.01)
var phraseLine = line(phrase, font(phraseFont, phraseSize), rgb(accent), kern: phraseSize * 0.02)
let textWidth = max(metrics(nameLine).width, metrics(phraseLine).width)
let available = box.width - iconSide - gap
if textWidth > available {
    let scale = available / textWidth
    nameSize *= scale; phraseSize *= scale
    nameLine = line(name, font(nameFont, nameSize), paper, kern: nameSize * 0.01)
    phraseLine = line(phrase, font(phraseFont, phraseSize), rgb(accent), kern: phraseSize * 0.02)
}
let nm = metrics(nameLine), pm = metrics(phraseLine)
let groupWidth = iconSide + gap + max(nm.width, pm.width)
let x0 = box.midX - groupWidth / 2

// Decoration: a faint prompter line either side of the group, at its middle.
let bar = h * 0.012
let pad = h * 0.06
ctx.setFillColor(rgb(accent, 0.35))
ctx.fill(CGRect(x: 0, y: box.midY - bar / 2, width: max(0, x0 - pad), height: bar))
let groupEnd = x0 + groupWidth
ctx.fill(CGRect(x: groupEnd + pad, y: box.midY - bar / 2, width: max(0, w - groupEnd - pad), height: bar))

ctx.draw(icon, in: CGRect(x: x0, y: box.midY - iconSide / 2, width: iconSide, height: iconSide))
let textX = x0 + iconSide + gap
let lineGap = phraseSize * 0.55
let blockHeight = nm.ascent + nm.descent + lineGap + pm.ascent + pm.descent
let top = box.midY + blockHeight / 2
draw(nameLine, x: textX, baseline: top - nm.ascent, in: ctx)
draw(phraseLine, x: textX, baseline: top - nm.ascent - nm.descent - lineGap - pm.ascent, in: ctx)

if guides {
    ctx.setStrokeColor(rgb(0x00FF66))
    ctx.setLineWidth(2)
    ctx.stroke(crop)
}

guard let image = ctx.makeImage(),
      let dest = CGImageDestinationCreateWithURL(outURL as CFURL, UTType.png.identifier as CFString, 1, nil) else {
    FileHandle.standardError.write(Data("Cannot write \(outURL.path)\n".utf8))
    exit(1)
}
CGImageDestinationAddImage(dest, image, nil)
guard CGImageDestinationFinalize(dest) else {
    FileHandle.standardError.write(Data("Cannot write \(outURL.path)\n".utf8))
    exit(1)
}
print("\(outURL.lastPathComponent) \(width)x\(height)")
