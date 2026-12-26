import CoreVideo
import Foundation

extension Spotlight {
  /// Call for every frame. Returns whether there is anything to draw.
  func follow(_ frame: CVPixelBuffer) -> Bool {
    withPlanes(of: frame) { brightness, _ in
      follow(
        brightness: brightness.bytes, rowStride: brightness.stride, guide: GuideInFrame(in: frame))
    } ?? false
  }

  /// A look at this frame, or at a part of its guide, begins. Call after `follow`.
  func startLook(at frame: CVPixelBuffer) {
    withPlanes(of: frame) { brightness, colours in
      startLook(
        brightness: brightness.bytes, blue: colours.bytes, red: colours.bytes.dropFirst(),
        strides: Strides(row: brightness.stride, colourRow: colours.stride, colourPixel: 2),
        guide: GuideInFrame(in: frame))
    }
  }

  /// The bytes are only there until `body` returns. Nothing is copied.
  @discardableResult
  private func withPlanes<Result>(
    of frame: CVPixelBuffer, _ body: (_ brightness: Plane, _ colours: Plane) -> Result
  ) -> Result? {
    CVPixelBufferLockBaseAddress(frame, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(frame, .readOnly) }
    guard let brightness = Plane(0, of: frame), let colours = Plane(1, of: frame) else {
      return nil
    }
    return body(brightness, colours)
  }
}

private struct Plane {
  let bytes: Data
  let stride: UInt32

  init?(_ index: Int, of frame: CVPixelBuffer) {
    guard let start = CVPixelBufferGetBaseAddressOfPlane(frame, index) else { return nil }
    let row = CVPixelBufferGetBytesPerRowOfPlane(frame, index)
    bytes = Data(
      bytesNoCopy: start, count: row * CVPixelBufferGetHeightOfPlane(frame, index),
      deallocator: .none)
    stride = UInt32(row)
  }
}

private extension GuideInFrame {
  /// Frames lie on their side.
  init(in frame: CVPixelBuffer) {
    let guide = GuideSquare(in: frame)
    self.init(left: UInt32(guide.x), top: UInt32(guide.y), side: UInt32(guide.side), degrees: 90)
  }
}
