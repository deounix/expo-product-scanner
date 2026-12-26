import AVFoundation

enum CameraFailure: LocalizedError {
  case off
  case noCamera
  case noAccess
  case usedByAnotherApp
  case tooHot
  case unsupported
  case noPicture
  case stopped(any Error)

  var errorDescription: String? {
    switch self {
    case .off: "The camera is off"
    case .noCamera: "This device has no camera"
    case .noAccess: "Camera access is off"
    case .usedByAnotherApp: "Another app is using the camera"
    case .tooHot: "The camera is paused because the phone is too hot"
    case .unsupported: "This camera cannot be used for scanning"
    case .noPicture: "The camera gave no picture. Is it on?"
    case .stopped(let error): "The camera stopped: \(error.localizedDescription)"
    }
  }
}

/// Runs the back camera and hands each frame over on `frameQueue`, dropping the ones that come late.
/// Unchecked because `isWanted` and `isConfigured` are confined to `Camera.queue`.
final class Camera: NSObject, @unchecked Sendable {
  /// Shared by all cameras, so one screen lets go of the device before the next one takes it.
  private static let queue = DispatchQueue(label: "product-scanner.camera", qos: .userInitiated)

  static let frameWidth = 1280
  static let frameHeight = 720

  let session = AVCaptureSession()

  private let onFrame: @Sendable (CVPixelBuffer, TimeInterval) -> Void
  private let onFailure: @Sendable (CameraFailure) -> Void
  private let output = AVCaptureVideoDataOutput()
  private var isWanted = false
  private var isConfigured = false

  init(
    frameQueue: DispatchQueue,
    onFrame: @escaping @Sendable (CVPixelBuffer, TimeInterval) -> Void,
    onFailure: @escaping @Sendable (CameraFailure) -> Void
  ) {
    self.onFrame = onFrame
    self.onFailure = onFailure
    super.init()
    output.setSampleBufferDelegate(self, queue: frameQueue)
    let notifications = NotificationCenter.default
    notifications.addObserver(
      self, selector: #selector(sessionWasInterrupted),
      name: AVCaptureSession.wasInterruptedNotification, object: session)
    notifications.addObserver(
      self, selector: #selector(sessionFailed),
      name: AVCaptureSession.runtimeErrorNotification, object: session)
  }

  func start() {
    Self.queue.async { [self] in
      isWanted = true
      guard Self.backCamera != nil else { return onFailure(.noCamera) }
      AVCaptureDevice.requestAccess(for: .video) { granted in
        Self.queue.async { self.run(isAllowed: granted) }
      }
    }
  }

  func stop() {
    Self.queue.async { [self] in
      isWanted = false
      if session.isRunning { session.stopRunning() }
    }
  }

  private static var backCamera: AVCaptureDevice? {
    .default(.builtInWideAngleCamera, for: .video, position: .back)
  }

  private func run(isAllowed: Bool) {
    guard isWanted, !session.isRunning else { return }
    guard isAllowed else { return onFailure(.noAccess) }
    guard let device = Self.backCamera else { return onFailure(.noCamera) }
    do {
      if !isConfigured { try configure(device) }
      isConfigured = true
      session.startRunning()
    } catch let failure as CameraFailure {
      onFailure(failure)
    } catch {
      onFailure(.stopped(error))
    }
  }

  private func configure(_ device: AVCaptureDevice) throws {
    let input = try AVCaptureDeviceInput(device: device)
    session.beginConfiguration()
    defer { session.commitConfiguration() }
    guard
      session.canSetSessionPreset(.hd1280x720), session.canAddInput(input),
      session.canAddOutput(output)
    else { throw CameraFailure.unsupported }
    session.sessionPreset = .hd1280x720
    session.addInput(input)
    session.addOutput(output)
    output.alwaysDiscardsLateVideoFrames = true
    output.videoSettings = [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange
    ]
    try focusOnHandheldProducts(device)
  }

  private func focusOnHandheldProducts(_ device: AVCaptureDevice) throws {
    try device.lockForConfiguration()
    defer { device.unlockForConfiguration() }
    if device.isFocusModeSupported(.continuousAutoFocus) { device.focusMode = .continuousAutoFocus }
    if device.isAutoFocusRangeRestrictionSupported { device.autoFocusRangeRestriction = .near }
  }

  /// The session resumes by itself when an interruption ends.
  @objc private func sessionWasInterrupted(_ notification: Notification) {
    guard
      let code = notification.userInfo?[AVCaptureSessionInterruptionReasonKey] as? Int,
      let reason = AVCaptureSession.InterruptionReason(rawValue: code)
    else { return }
    switch reason {
    case .videoDeviceInUseByAnotherClient, .videoDeviceNotAvailableWithMultipleForegroundApps:
      onFailure(.usedByAnotherApp)
    case .videoDeviceNotAvailableDueToSystemPressure:
      onFailure(.tooHot)
    default:
      break
    }
  }

  @objc private func sessionFailed(_ notification: Notification) {
    guard let error = notification.userInfo?[AVCaptureSessionErrorKey] as? AVError else { return }
    Self.queue.async { [self] in
      guard isWanted, isConfigured else { return }
      guard error.code == .mediaServicesWereReset else { return onFailure(.stopped(error)) }
      session.startRunning()
    }
  }
}

extension Camera: AVCaptureVideoDataOutputSampleBufferDelegate {
  func captureOutput(
    _ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer,
    from connection: AVCaptureConnection
  ) {
    guard let frame = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
    let time = CMSampleBufferGetPresentationTimeStamp(sampleBuffer).seconds
    autoreleasepool { onFrame(frame, time) }
  }
}
