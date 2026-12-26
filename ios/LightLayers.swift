import UIKit

/// The colours of a light and how sharp the screen is.
struct LightPaint {
  var light = UIColor.white
  var dark = UIColor.black
  var scale: CGFloat = 1
}

/// Draws one light.
@MainActor
final class LightLayers {
  /// Keeps the product as dark as the rest until its light is on.
  let cover = CAShapeLayer()
  /// Lies under the lines of every light, or it would cover the one next to it.
  let halo = CALayer()
  let lines = CALayer()
  let tick = CALayer()

  private static let style = lightStyle()
  private static let tickRim: CGFloat = 2

  private let casing = CAShapeLayer()
  private let line = CAShapeLayer()
  /// One for being recognised and one for being added.
  private let rings = [CAShapeLayer(), CAShapeLayer()]
  private let disc = CAShapeLayer()
  private let mark = CAShapeLayer()

  init() {
    halo.shadowOffset = .zero
    halo.shadowRadius = 4
    for shape in [casing, line] + rings { lines.addSublayer(shape) }
    for shape in [disc, mark] { tick.addSublayer(shape) }
    for shape in [casing, line, mark] + rings {
      shape.fillColor = nil
      shape.lineJoin = .round
    }
    let radius = CGFloat(Self.style.tickRadius)
    // The rim lies outside of the disc.
    let around = radius + Self.tickRim / 2
    let bounds = CGRect(x: -around, y: -around, width: 2 * around, height: 2 * around)
    disc.path = CGPath(ellipseIn: bounds, transform: nil)
    disc.lineWidth = Self.tickRim
    let points = Self.style.tick.map { CGFloat($0) * radius }
    let path = CGMutablePath()
    path.addLines(
      between: stride(from: 0, to: points.count - 1, by: 2).map {
        CGPoint(x: points[$0], y: points[$0 + 1])
      })
    mark.path = path
    mark.lineWidth = CGFloat(Self.style.tickWidth)
    mark.lineCap = .round
  }

  func remove() {
    for layer in [cover, halo, lines, tick] { layer.removeFromSuperlayer() }
  }

  /// `dim` is how dark the surroundings are.
  func draw(
    _ light: Light, _ outline: LitOutline, in guide: CGRect, dim: Float, with paint: LightPaint
  ) {
    for shape in [casing, line, disc, mark] + rings { shape.contentsScale = paint.scale }
    lines.opacity = light.alpha
    drawCover(light, outline, dim, paint)
    drawHalo(light, outline, paint)
    switch light.kind {
    case .product:
      let width = CGFloat(Self.style.productWidth)
      stroke(outline.path(width / 2), width: width, colour: paint.light, paint)
    case .doubtful:
      let width = CGFloat(Self.style.markWidth)
      let length = outline.length(width / 2) / CGFloat(max(light.dashes, 1))
      stroke(outline.path(width / 2), width: width, colour: .white, paint, dash: length)
    case .stranger:
      stroke(outline.corners, width: CGFloat(Self.style.markWidth), colour: .white, paint)
      for shape in [casing, line] { shape.lineCap = .round }
    }
    for (at, shape) in rings.enumerated() {
      drawRing(light.rings.indices.contains(at) ? light.rings[at] : nil, in: guide, shape, paint)
    }
    drawTick(light, in: guide, paint)
  }

  private func drawCover(
    _ light: Light, _ outline: LitOutline, _ dim: Float, _ paint: LightPaint
  ) {
    cover.isHidden = light.kind != .product || light.alpha == 1
    guard !cover.isHidden else { return }
    cover.path = outline.path(0)
    cover.fillColor = paint.dark.cgColor
    cover.opacity = dim * (1 - light.alpha)
  }

  private func drawHalo(_ light: Light, _ outline: LitOutline, _ paint: LightPaint) {
    halo.isHidden = light.kind != .product
    guard !halo.isHidden else { return }
    let width = CGFloat(Self.style.productWidth)
    halo.shadowPath = outline.ring(from: width, to: width + 6)
    halo.shadowColor = paint.light.cgColor
    halo.shadowOpacity = 0.7 * light.alpha
  }

  /// `dash` is how long a dash and its gap are. The rounded ends come on top of the pattern.
  private func stroke(
    _ path: CGPath, width: CGFloat, colour: UIColor, _ paint: LightPaint, dash: CGFloat? = nil
  ) {
    let cased = width + 2 * CGFloat(Self.style.casingWidth)
    casing.lineWidth = cased
    casing.strokeColor = paint.dark.withAlphaComponent(CGFloat(Self.style.casingAlpha)).cgColor
    line.lineWidth = width
    line.strokeColor = colour.cgColor
    let pattern = dash.map { length in
      let drawn = max(length * CGFloat(Self.style.dashShare) - cased, 0)
      return [NSNumber(value: drawn), NSNumber(value: length - drawn)]
    }
    for shape in [casing, line] {
      shape.path = path
      shape.lineCap = pattern == nil ? .butt : .round
      shape.lineDashPattern = pattern
    }
  }

  private func drawRing(
    _ ring: Ring?, in guide: CGRect, _ shape: CAShapeLayer, _ paint: LightPaint
  ) {
    shape.isHidden = ring == nil
    guard let ring else { return }
    shape.path = .closed(ring.line.points(in: guide))
    shape.lineWidth = CGFloat(ring.width)
    shape.strokeColor = paint.light.cgColor
    shape.opacity = ring.alpha
  }

  private func drawTick(_ light: Light, in guide: CGRect, _ paint: LightPaint) {
    tick.isHidden = light.tick == nil
    guard let place = light.tick else { return }
    disc.fillColor = paint.light.cgColor
    disc.strokeColor = paint.dark.cgColor
    mark.strokeColor = paint.dark.cgColor
    tick.position = CGPoint(x: guide.minX + CGFloat(place.x), y: guide.minY + CGFloat(place.y))
    tick.setAffineTransform(CGAffineTransform(scaleX: CGFloat(place.size), y: CGFloat(place.size)))
    tick.opacity = light.alpha * place.alpha
  }
}
