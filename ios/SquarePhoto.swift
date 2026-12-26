import CoreImage
import Foundation
import ImageIO
import UniformTypeIdentifiers

enum SquarePhotoError: Error {
  case notDrawn
  case notSaved
}

/// Turns the guide square of a sideways camera frame into an upright photo.
final class SquarePhoto {
  static let colours = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()
  private static let quality = 0.9
  private static let margin = 0.04

  private let context = CIContext()

  func take(_ frame: CVPixelBuffer) throws -> CGImage {
    let guide = GuideSquare(in: frame)
    // Core Image counts rows from the bottom.
    let bottom = CVPixelBufferGetHeight(frame) - guide.y - guide.side
    let square = CIImage(cvPixelBuffer: frame)
      .cropped(to: CGRect(x: guide.x, y: bottom, width: guide.side, height: guide.side))
      .oriented(.right)
    guard
      let photo = context.createCGImage(
        square, from: square.extent, format: .RGBA8, colorSpace: Self.colours)
    else { throw SquarePhotoError.notDrawn }
    return photo
  }

  /// The product alone on white, in the middle of a square picture of the same size.
  static func cutOut(_ photo: CGImage, along edge: [Float]) throws -> CGImage {
    let side = CGFloat(photo.width)
    guard
      let canvas = CGContext(
        data: nil, width: photo.width, height: photo.width, bitsPerComponent: 8, bytesPerRow: 0,
        space: colours, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
    else { throw SquarePhotoError.notDrawn }
    let whole = CGRect(x: 0, y: 0, width: side, height: side)
    canvas.setFillColor(gray: 1, alpha: 1)
    canvas.fill(whole)

    let outline = CGPath.smooth(edge, side: side)
    let product = outline.boundingBox
    let scale = side * (1 - 2 * margin) / max(product.width, product.height)
    // Rows count from the bottom here and from the top in the outline.
    canvas.translateBy(x: side / 2, y: side / 2)
    canvas.scaleBy(x: scale, y: -scale)
    canvas.translateBy(x: -product.midX, y: -product.midY)
    canvas.addPath(outline)
    canvas.clip()
    canvas.translateBy(x: 0, y: side)
    canvas.scaleBy(x: 1, y: -1)
    canvas.interpolationQuality = .high
    canvas.draw(photo, in: whole)
    guard let picture = canvas.makeImage() else { throw SquarePhotoError.notDrawn }
    return picture
  }

  static func save(_ photo: CGImage) throws -> URL {
    let url = URL.cachesDirectory.appending(path: "\(UUID().uuidString).jpg")
    let type = UTType.jpeg.identifier as CFString
    guard let file = CGImageDestinationCreateWithURL(url as CFURL, type, 1, nil) else {
      throw SquarePhotoError.notSaved
    }
    let options = [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary
    CGImageDestinationAddImage(file, photo, options)
    guard CGImageDestinationFinalize(file) else { throw SquarePhotoError.notSaved }
    return url
  }
}
