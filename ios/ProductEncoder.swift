import CoreML
import CoreVideo

enum ProductEncoderError: Error {
  case missingModel
  case pixelBuffer(CVReturn)
  case unexpectedInput
  case unexpectedOutput
}

/// What the model says about one square: the whole of it and then each spot, and a mask for each
/// spot. Little-endian `Float32`s, the layout the matcher and the database use.
struct Sight {
  let embeddings: Data
  let masks: Data
}

/// Describes what lies in the guide square.
/// Unchecked because it reuses its buffers: once loaded, use it from one queue.
final class ProductEncoder: @unchecked Sendable {
  static let dimension = 192
  private static let side = 384
  private static let rowBytes = side * 4
  /// Every so many pixels tell well enough how light a picture is.
  private static let brightnessStep = 16
  private static let spots = 9
  private static let maskSide = 96

  private let model: MLModel
  private let crop: FrameCrop
  private let image: CVPixelBuffer
  private let input: MLDictionaryFeatureProvider
  private let options = MLPredictionOptions()

  static func load(from modelURL: URL) async throws -> ProductEncoder {
    let configuration = MLModelConfiguration()
    configuration.computeUnits = .cpuAndNeuralEngine
    let model = try await MLModel.load(contentsOf: modelURL, configuration: configuration)
    let encoder = try ProductEncoder(model: model)
    _ = try encoder.lookAtImage()
    return encoder
  }

  private init(model: MLModel) throws {
    self.model = model
    crop = try FrameCrop(outputSide: Self.side)
    image = try Self.makeImage()
    input = try MLDictionaryFeatureProvider(dictionary: ["image": MLFeatureValue(pixelBuffer: image)])
    options.outputBackings = [
      "embeddings": try Self.floats(1, 1 + Self.spots, Self.dimension),
      "outlines": try Self.floats(1, Self.spots, Self.maskSide, Self.maskSide),
    ]
  }

  func look(at part: Square, of frame: CVPixelBuffer) throws -> Sight {
    try crop.write(part, of: frame, to: image)
    return try lookAtImage()
  }

  func look(at photo: CGImage) throws -> Sight {
    try SavedPhoto.write(photo, to: image)
    return try lookAtImage()
  }

  /// Takes what `pixels(of:)` returned, or the same with other colours.
  func look(at pixels: Data) throws -> Sight {
    guard pixels.count == Self.side * Self.rowBytes else { throw ProductEncoderError.unexpectedInput }
    withImage { row, bytes in
      pixels.copyBytes(to: bytes, from: row * Self.rowBytes..<(row + 1) * Self.rowBytes)
    }
    return try lookAtImage()
  }

  /// Four bytes for each pixel, without gaps.
  func pixels(of photo: CGImage) throws -> Data {
    try SavedPhoto.write(photo, to: image)
    var pixels = Data(capacity: Self.side * Self.rowBytes)
    withImage { _, bytes in pixels.append(contentsOf: bytes) }
    return pixels
  }

  /// How light some pixels of the last picture were.
  func brightness() -> Data {
    var brightness = Data(capacity: Self.side * Self.side / Self.brightnessStep)
    withImage { _, bytes in
      // Green makes up most of what the eye takes for brightness.
      let greens = stride(from: 1, to: bytes.count, by: 4 * Self.brightnessStep)
      brightness.append(contentsOf: greens.map { bytes[$0] })
    }
    return brightness
  }

  /// Row by row, because Core Video may pad them.
  private func withImage(_ visit: (Int, UnsafeMutableRawBufferPointer) -> Void) {
    CVPixelBufferLockBaseAddress(image, [])
    defer { CVPixelBufferUnlockBaseAddress(image, []) }
    guard let start = CVPixelBufferGetBaseAddress(image) else { return }
    for row in 0..<Self.side {
      let bytes = start + row * CVPixelBufferGetBytesPerRow(image)
      visit(row, UnsafeMutableRawBufferPointer(start: bytes, count: Self.rowBytes))
    }
  }

  private func lookAtImage() throws -> Sight {
    let output = try model.prediction(from: input, options: options)
    return Sight(
      embeddings: try Self.data(in: output, "embeddings", count: (1 + Self.spots) * Self.dimension),
      masks: try Self.data(in: output, "outlines", count: Self.spots * Self.maskSide * Self.maskSide))
  }

  private static func data(in output: any MLFeatureProvider, _ name: String, count: Int) throws -> Data {
    guard
      let values = output.featureValue(for: name)?.multiArrayValue,
      values.dataType == .float32, values.count == count
    else { throw ProductEncoderError.unexpectedOutput }
    // Core ML may pad the rows. The scalars come without gaps.
    return MLShapedArray<Float32>(values).scalars.withUnsafeBufferPointer { Data(buffer: $0) }
  }

  private static func floats(_ shape: Int...) throws -> MLMultiArray {
    try MLMultiArray(shape: shape.map { NSNumber(value: $0) }, dataType: .float32)
  }

  private static func makeImage() throws -> CVPixelBuffer {
    let attributes = [kCVPixelBufferIOSurfacePropertiesKey: [:] as CFDictionary] as CFDictionary
    var buffer: CVPixelBuffer?
    let status = CVPixelBufferCreate(nil, side, side, kCVPixelFormatType_32BGRA, attributes, &buffer)
    guard let buffer else { throw ProductEncoderError.pixelBuffer(status) }
    return buffer
  }
}
