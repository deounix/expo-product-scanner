import Accelerate
import CoreVideo

/// The centred square the user lines a product up with, in pixels.
struct GuideSquare: Equatable {
  let x: Int
  let y: Int
  let side: Int

  init(width: Int, height: Int) {
    side = (min(width, height) * 7 / 10).roundedDownToEven
    x = ((width - side) / 2).roundedDownToEven
    y = ((height - side) / 2).roundedDownToEven
  }

  init(in frame: CVPixelBuffer) {
    self.init(width: CVPixelBufferGetWidth(frame), height: CVPixelBufferGetHeight(frame))
  }

  /// `part` is measured upright. The frame lies on its side and is turned clockwise later.
  init(_ part: Square, in frame: CVPixelBuffer) {
    let guide = GuideSquare(in: frame)
    let shareOfGuide = { (share: Float) in Int((Float(guide.side) * share).rounded()) }
    side = shareOfGuide(part.side).roundedDownToEven
    x = (guide.x + shareOfGuide(part.y)).roundedDownToEven
    y = (guide.y + shareOfGuide(1 - part.x - part.side)).roundedDownToEven
  }
}

/// Where a point of the middle square of a frame, as wide as its short side, is in the guide: from 0 to
/// 1, or outside of that when it is beside the guide.
func shareOfGuide(_ position: CGFloat, shortSide: Int) -> Float {
  let guide = CGFloat(GuideSquare(width: shortSide, height: shortSide).side)
  return Float((position - (CGFloat(shortSide) - guide) / 2) / guide)
}

extension Square {
  static let whole = Square(x: 0, y: 0, side: 1)
}

private extension Int {
  /// Colour is stored once per two pixels, so a crop has to start and end on an even one.
  var roundedDownToEven: Int { self & ~1 }
}

enum FrameCropError: Error {
  case unsupportedPixelFormat(OSType)
  case unreadableFrame
  case vImage(vImage_Error)
}

/// Cuts a part of the guide square out of a sideways 420f camera frame and writes it upright, as BGRA.
/// Not thread-safe: it keeps its working memory between frames.
final class FrameCrop {
  private let outputSide: Int
  private let scaled: vImage_Buffer
  private var square: (pixels: vImage_Buffer, scale: BilinearScale)?

  init(outputSide: Int) throws {
    self.outputSide = outputSide
    scaled = try vImage_Buffer(width: outputSide, height: outputSide, bitsPerPixel: 32)
  }

  deinit {
    scaled.free()
    square?.pixels.free()
  }

  func write(_ part: Square, of frame: CVPixelBuffer, to output: CVPixelBuffer) throws {
    let format = CVPixelBufferGetPixelFormatType(frame)
    guard format == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange else {
      throw FrameCropError.unsupportedPixelFormat(format)
    }
    CVPixelBufferLockBaseAddress(frame, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(frame, .readOnly) }
    CVPixelBufferLockBaseAddress(output, [])
    defer { CVPixelBufferUnlockBaseAddress(output, []) }

    let place = GuideSquare(part, in: frame)
    var (square, scale) = try squareBuffer(side: place.side)
    var scaled = scaled
    try convert(frame, place, to: &square)
    try scale.write(&square, to: &scaled)
    try rotateUpright(&scaled, to: output)
  }

  private func squareBuffer(side: Int) throws -> (vImage_Buffer, BilinearScale) {
    if let square, square.pixels.width == side { return square }
    square?.pixels.free()
    square = nil
    let scale = try BilinearScale(from: side, to: outputSide)
    let created = (try vImage_Buffer(width: side, height: side, bitsPerPixel: 32), scale)
    square = created
    return created
  }

  private func convert(
    _ frame: CVPixelBuffer, _ place: GuideSquare, to square: inout vImage_Buffer
  ) throws {
    guard
      let luma = CVPixelBufferGetBaseAddressOfPlane(frame, 0),
      let chroma = CVPixelBufferGetBaseAddressOfPlane(frame, 1)
    else { throw FrameCropError.unreadableFrame }
    let lumaStride = CVPixelBufferGetBytesPerRowOfPlane(frame, 0)
    let chromaStride = CVPixelBufferGetBytesPerRowOfPlane(frame, 1)
    let side = vImagePixelCount(place.side)

    var lumaSquare = vImage_Buffer(
      data: luma + place.y * lumaStride + place.x,
      height: side, width: side, rowBytes: lumaStride)
    var chromaSquare = vImage_Buffer(
      data: chroma + place.y / 2 * chromaStride + place.x,
      height: side / 2, width: side / 2, rowBytes: chromaStride)
    var conversion = try YCbCrConversion(of: frame).info()
    let bgra: [UInt8] = [3, 2, 1, 0]
    try throwIfFailed(
      vImageConvert_420Yp8_CbCr8ToARGB8888(
        &lumaSquare, &chromaSquare, &square, &conversion, bgra, 255, vImage_Flags(kvImageNoFlags)))
  }

  private func rotateUpright(_ image: inout vImage_Buffer, to output: CVPixelBuffer) throws {
    guard let data = CVPixelBufferGetBaseAddress(output) else {
      throw FrameCropError.unreadableFrame
    }
    var upright = vImage_Buffer(
      data: data,
      height: vImagePixelCount(outputSide), width: vImagePixelCount(outputSide),
      rowBytes: CVPixelBufferGetBytesPerRow(output))
    let black: [UInt8] = [0, 0, 0, 255]
    try throwIfFailed(
      vImageRotate90_ARGB8888(
        &image, &upright, UInt8(kRotate90DegreesClockwise), black, vImage_Flags(kvImageNoFlags)))
  }
}

/// iPhones tag frames as BT.601 or BT.709 depending on the model and capture format.
private enum YCbCrConversion {
  case bt601, bt709

  init(of frame: CVPixelBuffer) {
    let matrix = CVBufferCopyAttachment(frame, kCVImageBufferYCbCrMatrixKey, nil) as? String
    self = matrix == kCVImageBufferYCbCrMatrix_ITU_R_601_4 as String ? .bt601 : .bt709
  }

  private var matrix: vImage_YpCbCrToARGBMatrix {
    switch self {
    case .bt601:
      vImage_YpCbCrToARGBMatrix(
        Yp: 1, Cr_R: 1.402, Cr_G: -0.714136, Cb_G: -0.344136, Cb_B: 1.772)
    case .bt709:
      vImage_YpCbCrToARGBMatrix(
        Yp: 1, Cr_R: 1.5748, Cr_G: -0.468124, Cb_G: -0.187324, Cb_B: 1.8556)
    }
  }

  func info() throws -> vImage_YpCbCrToARGB {
    var matrix = matrix
    var fullRange = vImage_YpCbCrPixelRange(
      Yp_bias: 0, CbCr_bias: 128, YpRangeMax: 255, CbCrRangeMax: 255,
      YpMax: 255, YpMin: 0, CbCrMax: 255, CbCrMin: 0)
    var info = vImage_YpCbCrToARGB()
    try throwIfFailed(
      vImageConvert_YpCbCrToARGB_GenerateConversion(
        &matrix, &fullRange, &info, kvImage420Yp8_CbCr8, kvImageARGB8888,
        vImage_Flags(kvImageNoFlags)))
    return info
  }
}

func throwIfFailed(_ error: vImage_Error) throws {
  guard error == kvImageNoError else { throw FrameCropError.vImage(error) }
}
