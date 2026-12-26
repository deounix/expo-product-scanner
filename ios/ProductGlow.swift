import UIKit

/// Draws what the spotlight lights up. Lies above the preview.
@MainActor
final class ProductGlow {
  let layer = CALayer()
  var paint = LightPaint()

  private let spotlight: Spotlight
  private let shade = CAShapeLayer()
  private let covers = CALayer()
  private let halos = CALayer()
  private let lines = CALayer()
  private let ticks = CALayer()
  private var lights: [LightLayers] = []
  private var guide = CGRect.zero
  private var clock: CADisplayLink?
  private var nextDrawing: CFTimeInterval = 0

  init(_ spotlight: Spotlight) {
    self.spotlight = spotlight
    layer.masksToBounds = true
    shade.fillRule = .evenOdd
    for part in [shade, covers, halos, lines, ticks] { layer.addSublayer(part) }
  }

  /// Something changed.
  func update(in guide: CGRect) {
    self.guide = guide
    draw()
  }

  private func draw() {
    guard !guide.isEmpty else { return }
    let drawing = spotlight.draw(
      side: Float(guide.width), isCalm: UIAccessibility.isReduceMotionEnabled)
    let outlines = drawing.lights.map { LitOutline($0, in: guide) }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    let products = zip(drawing.lights, outlines).filter { $0.0.kind == .product }
    darken(by: drawing.dim, except: products.map { $0.1.path(0) })
    adjustLayers(to: outlines.count)
    for (at, light) in drawing.lights.enumerated() {
      lights[at].draw(light, outlines[at], in: guide, dim: drawing.dim, with: paint)
    }
    CATransaction.commit()
    drawAgain(in: drawing.againInMillis)
  }

  private func darken(by dim: Float, except holes: [CGPath]) {
    shade.isHidden = dim == 0
    shade.opacity = dim
    shade.fillColor = paint.dark.cgColor
    let path = CGMutablePath()
    path.addRect(layer.bounds)
    if let first = holes.first {
      // Where two of them overlap, the even-odd rule would fill the hole again.
      path.addPath(holes.dropFirst().reduce(first) { $0.union($1) })
    }
    shade.path = path
  }

  private func adjustLayers(to count: Int) {
    while lights.count > count { lights.removeLast().remove() }
    while lights.count < count {
      let new = LightLayers()
      covers.addSublayer(new.cover)
      halos.addSublayer(new.halo)
      lines.addSublayer(new.lines)
      ticks.addSublayer(new.tick)
      lights.append(new)
    }
  }

  private func drawAgain(in millis: UInt32?) {
    guard let millis else {
      clock?.invalidate()
      clock = nil
      return
    }
    nextDrawing = CACurrentMediaTime() + CFTimeInterval(millis) / 1_000
    guard clock == nil else { return }
    let ticker = Ticker { [weak self] in
      guard let self else { return false }
      if CACurrentMediaTime() >= nextDrawing { draw() }
      return true
    }
    let clock = CADisplayLink(target: ticker, selector: #selector(Ticker.tick))
    clock.add(to: .main, forMode: .common)
    self.clock = clock
  }
}

/// A display link keeps its target, so the target must not be the glow itself.
@MainActor
private final class Ticker: NSObject {
  /// Returns whether to go on.
  private let onTick: () -> Bool

  init(_ onTick: @escaping () -> Bool) {
    self.onTick = onTick
  }

  @objc func tick(_ clock: CADisplayLink) {
    if !onTick() { clock.invalidate() }
  }
}
