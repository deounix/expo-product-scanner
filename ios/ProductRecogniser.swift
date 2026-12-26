import CoreVideo
import Foundation
import os

/// What the user has not been told yet.
enum News {
  case barcode(String)
  case looks(Sighting)
  case framing(Framing)
}

/// The loaded model and the taught products, shared by the module and every camera view.
/// Unchecked: `encoder`, `barcodes`, `photos` and `nextSquare` are touched only on `queue`.
final class ProductRecogniser: @unchecked Sendable {
  static let shared = ProductRecogniser()
  /// Changes whenever photos should be described again.
  static let modelVersion = "pe-core-t16-384-4"
  /// Embeddings from these versions can still be compared with new ones.
  static let comparableVersions = ["pe-core-t16-384-3", "pe-core-t16-384-2"]

  private static let log = Logger(subsystem: "ProductScanner", category: "products")

  /// Reads frames one at a time.
  let queue = DispatchQueue(label: "product-scanner.frames", qos: .userInitiated)

  private let barcodes = BarcodeReader()
  private let barcodeWatch = BarcodeWatch()
  private let photos = SquarePhoto()
  private var encoder: ProductEncoder?
  private var nextSquare = Square.whole
  /// The lights on the camera preview that is running.
  private let spotlight = OSAllocatedUnfairLock<Spotlight?>(initialState: nil)
  private let currentMatcher = OSAllocatedUnfairLock(initialState: newMatcher())
  private let loading = OSAllocatedUnfairLock<Task<Void, any Error>?>(initialState: nil)
  /// Goes up on every reset, so a look that started before it can be thrown away.
  private let round = OSAllocatedUnfairLock(initialState: 0)

  func prepare() async throws {
    let task = loading.withLock { loading in
      if let loading { return loading }
      let task = Task(priority: .userInitiated) { try await self.loadEncoder() }
      loading = task
      return task
    }
    do {
      try await task.value
    } catch {
      loading.withLock { $0 = nil }
      throw error
    }
  }

  /// Returns the ids of those it could not read. It knows all the others.
  func replaceProducts(with products: [TaughtProduct]) -> [String] {
    let matcher = Self.newMatcher()
    var unreadable: [String] = []
    for product in products {
      do {
        try matcher.put(productId: product.id, photos: product.embeddings, views: product.views)
      } catch {
        Self.log.error("Product left out: \(error)")
        unreadable.append(product.id)
      }
    }
    currentMatcher.withLock { $0 = matcher }
    return unreadable
  }

  func put(_ product: TaughtProduct) throws {
    try matcher.put(productId: product.id, photos: product.embeddings, views: product.views)
  }

  func removeProduct(id: String) {
    _ = matcher.remove(productId: id)
  }

  func closest(to embeddings: [Data], exceptId: String?) throws -> Candidate? {
    try matcher.closestTo(photos: embeddings, exceptId: exceptId)
  }

  func scanNext() {
    startOver()
    barcodeWatch.scanNext()
  }

  func light(up spotlight: Spotlight) {
    self.spotlight.withLock { $0 = spotlight }
  }

  /// Another camera may have started before this one stopped.
  func leave(_ spotlight: Spotlight) {
    self.spotlight.withLock { if $0 === spotlight { $0 = nil } }
  }

  func showAdded(_ productId: String) {
    spotlight.withLock { $0 }?.confirm(productId: productId)
  }

  func skipBarcode(_ code: String) {
    barcodeWatch.skip(code: code)
  }

  /// Returns `nil` when there is no new barcode to report. Call on `queue`.
  func readBarcode(in frame: CVPixelBuffer, at time: TimeInterval, for reading: Reading) throws
    -> News?
  {
    let codes = try barcodes.codes(in: frame)
    guard let code = barcodeWatch.read(codes: codes, now: time, reading: reading) else { return nil }
    // The card now shows this barcode, so a look reported before it is news again.
    startOver()
    return .barcode(code)
  }

  /// Call on `queue`.
  func recognise(_ frame: CVPixelBuffer, lighting spotlight: Spotlight) throws -> News? {
    guard !barcodeWatch.isCodeInView(), let encoder else { return nil }
    let started = currentRound
    spotlight.startLook(at: frame)
    let sight = try encoder.look(at: nextSquare, of: frame)
    guard currentRound == started else { return nil }
    let look = try matcher.observe(
      embeddings: sight.embeddings, masks: sight.masks, brightness: encoder.brightness(),
      square: nextSquare, spotlight: spotlight)
    nextSquare = look.next
    return look.news.map(News.looks)
  }

  /// Call on `queue`.
  func aim(at frame: CVPixelBuffer, lighting spotlight: Spotlight) throws -> News? {
    guard let encoder else { return nil }
    spotlight.startLook(at: frame)
    let sight = try encoder.look(at: .whole, of: frame)
    let framing = try matcher.aim(
      embeddings: sight.embeddings, masks: sight.masks, spotlight: spotlight)
    return framing.map(News.framing)
  }

  /// Call on `queue`, after `prepare()`.
  func photograph(_ frame: CVPixelBuffer) throws -> CapturedPhoto {
    guard let encoder else { throw ProductEncoderError.missingModel }
    let lesson = try lesson(from: encoder.look(at: .whole, of: frame))
    guard !lesson.isEmpty else { throw NothingInSquareException() }
    let photo = try photos.take(frame)
    return try describe(photo, savedAt: SquarePhoto.save(photo), lesson)
  }

  func describePhoto(at url: URL) async throws -> CapturedPhoto {
    try await withEncoder { encoder in
      let photo = try SavedPhoto.open(url)
      return try self.describe(photo, savedAt: url, self.lesson(from: encoder.look(at: photo)))
    }
  }

  /// Pauses between views, so that the camera can keep looking and a warm phone can cool down.
  func describeViews(ofPhotoAt url: URL) async throws -> Data {
    let pixels = try await withEncoder { encoder in
      let pixels = try encoder.pixels(of: SavedPhoto.open(url))
      guard try !self.lesson(from: encoder.look(at: pixels)).isEmpty else {
        throw NothingInSquareException()
      }
      return pixels
    }
    var described = Data()
    for view in try otherViews(photo: pixels) {
      try await Task.sleep(for: ProcessInfo.processInfo.thermalState.restBetweenViews)
      described += try await withEncoder { encoder in
        let sight = try encoder.look(at: view)
        return try self.matcher.view(embeddings: sight.embeddings, masks: sight.masks)
      }
    }
    return described
  }

  private var currentRound: Int { round.withLock { $0 } }

  private func startOver() {
    round.withLock { $0 += 1 }
    matcher.reset()
  }

  private func withEncoder<Result: Sendable>(
    _ work: @escaping @Sendable (ProductEncoder) throws -> Result
  ) async throws -> Result {
    try await prepare()
    return try await withCheckedThrowingContinuation { waiting in
      queue.async {
        waiting.resume(
          with: Swift.Result {
            guard let encoder = self.encoder else { throw ProductEncoderError.missingModel }
            return try work(encoder)
          })
      }
    }
  }

  private func lesson(from sight: Sight) throws -> Lesson {
    try matcher.lesson(embeddings: sight.embeddings, masks: sight.masks)
  }

  private func describe(_ photo: CGImage, savedAt url: URL, _ lesson: Lesson) throws
    -> CapturedPhoto
  {
    let cutOut = try lesson.cutOut.map {
      try SquarePhoto.save(SquarePhoto.cutOut(photo, along: $0))
    }
    return CapturedPhoto(url: url, cutOut: cutOut, embedding: lesson.embedding)
  }

  private var matcher: ProductMatcher { currentMatcher.withLock { $0 } }

  private static func newMatcher() -> ProductMatcher {
    ProductMatcher(dimension: UInt32(ProductEncoder.dimension))
  }

  private func loadEncoder() async throws {
    let resources = Bundle(for: ProductRecogniser.self)
      .url(forResource: "ProductScannerResources", withExtension: "bundle")
      .flatMap(Bundle.init(url:))
    guard let url = resources?.url(forResource: "ProductEncoder", withExtension: "mlmodelc") else {
      throw ProductEncoderError.missingModel
    }
    // The first Vision request takes hundreds of milliseconds, so it should not meet a real frame.
    queue.async { self.barcodes.warmUp() }
    let encoder = try await ProductEncoder.load(from: url)
    queue.async { self.encoder = encoder }
  }
}

private extension ProcessInfo.ThermalState {
  /// How long work that nobody waits for should pause, so that the phone can cool down. As on Android.
  var restBetweenViews: Duration {
    switch self {
    case .nominal, .fair: .zero
    case .serious: .milliseconds(350)
    case .critical: .seconds(1)
    @unknown default: .seconds(1)
    }
  }
}
