import CoreGraphics
import Foundation

/// The outline of a thing on screen, and the way out at each point.
struct LitOutline {
  let points: [CGPoint]
  let outward: [CGPoint]

  init(_ light: Light, in guide: CGRect) {
    points = light.line.points(in: guide)
    outward = light.outward.points
  }

  /// A closed line around the thing, `away` points outside its outline.
  func path(_ away: CGFloat) -> CGPath {
    .closed(line(away))
  }

  /// Everything between two distances from the outline.
  func ring(from inner: CGFloat, to outer: CGFloat) -> CGPath {
    let path = CGMutablePath()
    path.addLines(between: line(outer))
    path.closeSubpath()
    path.addLines(between: line(inner).reversed())
    path.closeSubpath()
    return path
  }

  func length(_ away: CGFloat) -> CGFloat {
    let line = line(away)
    return zip(line, line.dropFirst() + line.prefix(1))
      .reduce(0) { $0 + hypot($1.1.x - $1.0.x, $1.1.y - $1.0.y) }
  }

  /// For a stranger, whose points are four corners of three points each.
  var corners: CGPath {
    let path = CGMutablePath()
    for start in stride(from: 0, to: points.count - 2, by: 3) {
      path.addLines(between: Array(points[start..<start + 3]))
    }
    return path
  }

  private func line(_ away: CGFloat) -> [CGPoint] {
    zip(points, outward).map { CGPoint(x: $0.x + $1.x * away, y: $0.y + $1.y * away) }
  }
}

extension CGPath {
  static func closed(_ line: [CGPoint]) -> CGPath {
    let path = CGMutablePath()
    path.addLines(between: line)
    path.closeSubpath()
    return path
  }
}

extension Data {
  func points(in guide: CGRect) -> [CGPoint] {
    points.map { CGPoint(x: guide.minX + $0.x, y: guide.minY + $0.y) }
  }

  /// Pairs of little-endian `Float32`s.
  fileprivate var points: [CGPoint] {
    withUnsafeBytes { bytes in
      let float = { (at: Int) in
        let bits = bytes.loadUnaligned(fromByteOffset: at, as: UInt32.self)
        return CGFloat(Float(bitPattern: UInt32(littleEndian: bits)))
      }
      return stride(from: 0, to: bytes.count - 7, by: 8).map {
        CGPoint(x: float($0), y: float($0 + 4))
      }
    }
  }
}
