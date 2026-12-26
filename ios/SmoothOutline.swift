import CoreGraphics

extension CGPath {
  /// A closed path through `edge`, pairs of x and y from 0 to 1, on a square with this side. It curves
  /// from the middle of one step to the middle of the next, so the pixels of the mask do not show.
  static func smooth(_ edge: [Float], side: CGFloat) -> CGPath {
    let path = CGMutablePath()
    let points = stride(from: 0, to: edge.count - 1, by: 2).map {
      CGPoint(x: CGFloat(edge[$0]) * side, y: CGFloat(edge[$0 + 1]) * side)
    }
    guard let first = points.first, var last = points.last else { return path }
    path.move(to: last.halfway(to: first))
    last = first
    for point in points.dropFirst() + [first] {
      path.addQuadCurve(to: last.halfway(to: point), control: last)
      last = point
    }
    path.closeSubpath()
    return path
  }
}

private extension CGPoint {
  func halfway(to other: CGPoint) -> CGPoint {
    CGPoint(x: (x + other.x) / 2, y: (y + other.y) / 2)
  }
}
