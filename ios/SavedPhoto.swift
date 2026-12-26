import Accelerate
import CoreVideo
import ImageIO

enum SavedPhotoError: Error {
  case unreadable
  case notSquare
}

/// Reads back what `SquarePhoto` saved, scaled the way `FrameCrop` scales a camera frame.
enum SavedPhoto {
  static func open(_ url: URL) throws -> CGImage {
    guard
      let source = CGImageSourceCreateWithURL(url as CFURL, nil),
      let photo = CGImageSourceCreateImageAtIndex(source, 0, nil)
    else { throw SavedPhotoError.unreadable }
    return photo
  }

  static func write(_ photo: CGImage, to output: CVPixelBuffer) throws {
    guard
      let format = vImage_CGImageFormat(
        bitsPerComponent: 8, bitsPerPixel: 32, colorSpace: SquarePhoto.colours,
        bitmapInfo: CGBitmapInfo(
          rawValue: CGBitmapInfo.byteOrder32Little.rawValue
            | CGImageAlphaInfo.noneSkipFirst.rawValue))
    else { throw SavedPhotoError.unreadable }
    let side = CVPixelBufferGetWidth(output)
    guard photo.width == photo.height else { throw SavedPhotoError.notSquare }

    var pixels = try vImage_Buffer(cgImage: photo, format: format)
    defer { pixels.free() }
    CVPixelBufferLockBaseAddress(output, [])
    defer { CVPixelBufferUnlockBaseAddress(output, []) }
    var scaled = vImage_Buffer(
      data: CVPixelBufferGetBaseAddress(output),
      height: vImagePixelCount(side), width: vImagePixelCount(side),
      rowBytes: CVPixelBufferGetBytesPerRow(output))
    try BilinearScale(from: photo.width, to: side).write(&pixels, to: &scaled)
  }
}
