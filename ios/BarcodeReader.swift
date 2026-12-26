import CoreVideo
import Vision

/// Not thread-safe.
final class BarcodeReader {
  private let request: VNDetectBarcodesRequest = {
    let request = VNDetectBarcodesRequest()
    request.symbologies = [.ean13, .ean8]
    return request
  }()

  func warmUp() {
    var blank: CVPixelBuffer?
    CVPixelBufferCreate(
      nil, Camera.frameWidth, Camera.frameHeight, kCVPixelFormatType_420YpCbCr8BiPlanarFullRange,
      nil, &blank)
    guard let blank else { return }
    _ = try? codes(in: blank)
  }

  /// A code whose middle is in the guide may reach out of it, so a larger square is read.
  func codes(in frame: CVPixelBuffer) throws -> [CodeInFrame] {
    // The frame lies on its side, and Vision wants shares of the upright one.
    let side = CVPixelBufferGetHeight(frame)
    let height = CGFloat(side) / CGFloat(CVPixelBufferGetWidth(frame))
    request.regionOfInterest = CGRect(x: 0, y: (1 - height) / 2, width: 1, height: height)
    try VNImageRequestHandler(cvPixelBuffer: frame, orientation: .right).perform([request])
    return (request.results ?? []).compactMap { code in
      guard let text = code.payloadStringValue else { return nil }
      // The box is measured in shares of the region of interest, from the lower left corner.
      let box = code.boundingBox
      return CodeInFrame(
        text: text,
        x: shareOfGuide(box.midX * CGFloat(side), shortSide: side),
        y: shareOfGuide((1 - box.midY) * CGFloat(side), shortSide: side))
    }
  }
}
