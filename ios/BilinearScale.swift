import Accelerate

/// vImage scales with Lanczos, which sharpens. Android scales bilinearly and the matcher's thresholds
/// were picked for that, so iOS has to do the same.
final class BilinearScale {
  private let filter: UnsafeMutableRawPointer
  private let narrowed: vImage_Buffer
  /// Vertical shears keep the bottom row in place. A smaller result has to be read from there, and a
  /// larger one moved back.
  private let bottomOffset: vImagePixelCount
  private let lift: Float

  init(from input: Int, to output: Int) throws {
    let scale = Float(output) / Float(input)
    let flags = vImage_Flags(kvImageNoFlags)
    bottomOffset = vImagePixelCount(max(0, input - output))
    lift = Float(min(0, input - output)) * scale
    narrowed = try vImage_Buffer(width: output, height: input, bitsPerPixel: 32)
    filter = .allocate(
      byteCount: vImageGetResamplingFilterSize(scale, triangle, 1, flags), alignment: 16)
    try throwIfFailed(
      vImageNewResamplingFilterForFunctionUsingBuffer(filter, scale, triangle, 1, nil, flags))
  }

  deinit {
    narrowed.free()
    filter.deallocate()
  }

  func write(_ source: inout vImage_Buffer, to destination: inout vImage_Buffer) throws {
    var narrowed = narrowed
    let unused: [UInt8] = [0, 0, 0, 0]
    let flags = vImage_Flags(kvImageEdgeExtend)
    try throwIfFailed(
      vImageHorizontalShear_ARGB8888(&source, &narrowed, 0, 0, 0, 0, filter, unused, flags))
    try throwIfFailed(
      vImageVerticalShear_ARGB8888(
        &narrowed, &destination, 0, bottomOffset, lift, 0, filter, unused, flags))
  }
}

private func triangle(
  distances: UnsafePointer<Float>?, weights: UnsafeMutablePointer<Float>?, count: UInt,
  _: UnsafeMutableRawPointer?
) {
  guard let distances, let weights else { return }
  let count = Int(count)
  var total: Float = 0
  for i in 0..<count {
    weights[i] = max(0, 1 - abs(distances[i]))
    total += weights[i]
  }
  guard total > 0 else { return }
  for i in 0..<count { weights[i] /= total }
}
