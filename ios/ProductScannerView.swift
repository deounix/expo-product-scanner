import AVFoundation
import ExpoModulesCore

final class ProductScannerView: ExpoView {
  let onSighting = EventDispatcher()
  let onFraming = EventDispatcher()
  let onCameraError = EventDispatcher()

  var active = false
  var task = ScannerTask.scan
  var lightColour: UIColor {
    get { glow.paint.light }
    set { glow.paint.light = newValue }
  }
  var shadeColour: UIColor {
    get { glow.paint.dark }
    set { glow.paint.dark = newValue }
  }

  private let recogniser = ProductRecogniser.shared
  private let preview = AVCaptureVideoPreviewLayer()
  private let spotlight = Spotlight()
  private lazy var glow = ProductGlow(spotlight)
  private var isCameraOn = false

  private lazy var reader = FrameReader(
    recogniser: recogniser, spotlight: spotlight,
    onNews: { [weak self] news in
      DispatchQueue.main.async { self?.report(news) }
    },
    onLight: { [weak self] in
      DispatchQueue.main.async { self?.updateGlow() }
    })

  private lazy var camera = Camera(
    frameQueue: recogniser.queue,
    onFrame: { [reader] frame, time in reader.read(frame, at: time) },
    onFailure: { [weak self, reader] failure in
      reader.fail(failure)
      DispatchQueue.main.async { self?.report(failure) }
    })

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    preview.videoGravity = .resizeAspectFill
    preview.session = camera.session
    layer.addSublayer(preview)
    layer.addSublayer(glow.layer)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    preview.frame = bounds
    glow.layer.frame = bounds
    glow.paint.scale = traitCollection.displayScale
    CATransaction.commit()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    updateCamera()
  }

  func updateCamera() {
    let shouldRun = active && window != nil
    reader.setTask(shouldRun ? task : nil)
    guard shouldRun != isCameraOn else { return }
    isCameraOn = shouldRun
    if shouldRun {
      startCamera()
    } else {
      camera.stop()
      reader.close()
    }
  }

  func takePhoto() async throws -> ProductPhoto {
    ProductPhoto(try await reader.takePhoto())
  }

  private func startCamera() {
    reader.open()
    camera.start()
  }

  private func updateGlow() {
    glow.update(in: guideOnScreen)
  }

  private func report(_ news: News) {
    // The frame may have been read just before the screen turned the camera off.
    guard isCameraOn else { return }
    switch news {
    case .barcode(let code): onSighting(SightingEvent(barcode: code))
    case .looks(let sighting): onSighting(SightingEvent(sighting))
    case .framing(let framing): onFraming(FramingEvent(framing))
    }
  }

  /// The layer knows how the frame is turned and cropped to fill it.
  private var guideOnScreen: CGRect {
    let (width, height) = (Camera.frameWidth, Camera.frameHeight)
    let guide = GuideSquare(width: width, height: height)
    return preview.layerRectConverted(
      fromMetadataOutputRect: CGRect(
        x: CGFloat(guide.x) / CGFloat(width), y: CGFloat(guide.y) / CGFloat(height),
        width: CGFloat(guide.side) / CGFloat(width), height: CGFloat(guide.side) / CGFloat(height)))
  }

  private func report(_ failure: CameraFailure) {
    onCameraError(["message": failure.localizedDescription])
  }
}
