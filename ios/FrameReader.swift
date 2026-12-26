import CoreVideo
import Foundation
import os

struct CapturedPhoto: Sendable {
  let url: URL
  /// The product alone on white, when its outline was clear enough.
  let cutOut: URL?
  let embedding: Data
}

/// Whether frames are coming, so a photo request fails instead of waiting for ever.
private enum Feed {
  case off
  case open
  case failed(CameraFailure)
}

/// Unchecked: all state is touched only on `recogniser.queue`.
final class FrameReader: @unchecked Sendable {
  private static let log = Logger(subsystem: "ProductScanner", category: "frames")
  private static let photoTimeout: TimeInterval = 3

  private let recogniser: ProductRecogniser
  private let spotlight: Spotlight
  private let onNews: @Sendable (News) -> Void
  private let onLight: @Sendable () -> Void

  private var task: ScannerTask?
  private var lastRead: TimeInterval = 0
  private var lastLook: TimeInterval = 0
  private var photoRequests: [UUID: CheckedContinuation<CapturedPhoto, any Error>] = [:]
  private var feed = Feed.off

  /// `onLight` is called when the lights have changed.
  init(
    recogniser: ProductRecogniser, spotlight: Spotlight,
    onNews: @escaping @Sendable (News) -> Void, onLight: @escaping @Sendable () -> Void
  ) {
    self.recogniser = recogniser
    self.spotlight = spotlight
    self.onNews = onNews
    self.onLight = onLight
  }

  /// `nil` while the camera is off.
  func setTask(_ task: ScannerTask?) {
    recogniser.queue.async { [self] in
      if task != nil, task != self.task {
        recogniser.scanNext()
        if spotlight.goOut() { onLight() }
      }
      self.task = task
    }
  }

  func open() {
    recogniser.queue.async { [self] in
      feed = .open
      recogniser.light(up: spotlight)
    }
  }

  func close() {
    recogniser.queue.async { [self] in
      feed = .off
      recogniser.leave(spotlight)
      if spotlight.goOut() { onLight() }
      finishPhotoRequests(with: .failure(CameraFailure.off))
    }
  }

  func fail(_ failure: CameraFailure) {
    recogniser.queue.async { [self] in
      feed = .failed(failure)
      finishPhotoRequests(with: .failure(failure))
    }
  }

  func takePhoto() async throws -> CapturedPhoto {
    try await recogniser.prepare()
    return try await withCheckedThrowingContinuation { request in
      recogniser.queue.async { [self] in
        switch feed {
        case .open: waitForFrame(request)
        case .off: request.resume(throwing: CameraFailure.off)
        case .failed(let failure): request.resume(throwing: failure)
        }
      }
    }
  }

  /// Call on the recogniser's queue.
  func read(_ frame: CVPixelBuffer, at time: TimeInterval) {
    // A last frame can still arrive after the camera was told to stop.
    if case .off = feed { return }
    feed = .open
    guard photoRequests.isEmpty else {
      return finishPhotoRequests(with: Result { try recogniser.photograph(frame) })
    }
    guard let task else { return }
    let thermalState = ProcessInfo.processInfo.thermalState
    // On a warm phone the looks come too slowly to light anything up, and following it costs heat.
    let canFollow = task != .barcode && thermalState.pauseBetweenFrames == 0
    let isLit = canFollow ? spotlight.follow(frame) : spotlight.goOut()
    if isLit { onLight() }
    guard time - lastRead >= thermalState.pauseBetweenFrames else { return }
    lastRead = time
    do {
      if task != .teach,
        let news = try recogniser.readBarcode(
          in: frame, at: time, for: task == .scan ? .scan : .lesson)
      {
        if spotlight.goOut() { onLight() }
        return onNews(news)
      }
      guard
        task != .barcode, time - lastLook >= thermalState.pauseBetweenLooks
      else { return }
      lastLook = time
      let news =
        try task == .teach
        ? recogniser.aim(at: frame, lighting: spotlight)
        : recogniser.recognise(frame, lighting: spotlight)
      onLight()
      if let news { onNews(news) }
    } catch {
      Self.log.error("Frame skipped: \(error)")
    }
  }

  /// Frames can also stop without a failure, as during a phone call.
  private func waitForFrame(_ request: CheckedContinuation<CapturedPhoto, any Error>) {
    let id = UUID()
    photoRequests[id] = request
    recogniser.queue.asyncAfter(deadline: .now() + Self.photoTimeout) { [self] in
      photoRequests.removeValue(forKey: id)?.resume(throwing: CameraFailure.noPicture)
    }
  }

  private func finishPhotoRequests(with result: Result<CapturedPhoto, any Error>) {
    for request in photoRequests.values { request.resume(with: result) }
    photoRequests.removeAll()
  }
}

private extension ProcessInfo.ThermalState {
  var pauseBetweenFrames: TimeInterval {
    switch self {
    case .nominal, .fair: 0
    case .serious, .critical: 0.2
    @unknown default: 0.2
    }
  }

  /// The matcher counts looks, so they have to come about as far apart as on Android.
  var pauseBetweenLooks: TimeInterval { self == .critical ? 1 : 0.12 }
}
