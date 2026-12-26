import AVFoundation
import ExpoModulesCore

public final class ProductScannerModule: Module {
  public func definition() -> ModuleDefinition {
    let recogniser = ProductRecogniser.shared

    Name("ProductScanner")

    Constant("modelVersion") { ProductRecogniser.modelVersion }

    Constant("comparableVersions") { ProductRecogniser.comparableVersions }

    AsyncFunction("prepare") { () async throws in
      try await recogniser.prepare()
    }

    AsyncFunction("describePhoto") { (uri: URL) async throws -> ProductPhoto in
      ProductPhoto(try await recogniser.describePhoto(at: uri))
    }

    AsyncFunction("describeViews") { (uri: URL) async throws -> Data in
      try await recogniser.describeViews(ofPhotoAt: uri)
    }

    AsyncFunction("loadProducts") { (products: [TaughtProduct]) -> [String] in
      recogniser.replaceProducts(with: products)
    }

    AsyncFunction("putProduct") { (product: TaughtProduct) in
      try recogniser.put(product)
    }

    AsyncFunction("removeProduct") { (productId: String) in
      recogniser.removeProduct(id: productId)
    }

    AsyncFunction("closestTo") {
      (embeddings: [Data], exceptId: String?) throws -> CandidateRecord? in
      try recogniser.closest(to: embeddings, exceptId: exceptId).map(CandidateRecord.init)
    }

    Function("scanNext") {
      recogniser.scanNext()
    }

    Function("showAdded") { (productId: String) in
      recogniser.showAdded(productId)
    }

    Function("skipBarcode") { (code: String) in
      recogniser.skipBarcode(code)
    }

    AsyncFunction("requestCameraAccess") { () async -> Bool in
      await AVCaptureDevice.requestAccess(for: .video)
    }

    View(ProductScannerView.self) {
      Events("onSighting", "onFraming", "onCameraError")

      Prop("active") { (view: ProductScannerView, active: Bool) in
        view.active = active
      }

      Prop("task") { (view: ProductScannerView, task: ScannerTask) in
        view.task = task
      }

      Prop("lightColor") { (view: ProductScannerView, color: UIColor) in
        view.lightColour = color
      }

      Prop("shadeColor") { (view: ProductScannerView, color: UIColor) in
        view.shadeColour = color
      }

      OnViewDidUpdateProps { (view: ProductScannerView) in
        view.updateCamera()
      }

      AsyncFunction("takePhoto") { (view: ProductScannerView, promise: Promise) in
        Task {
          do {
            promise.resolve(try await view.takePhoto())
          } catch {
            promise.reject(error)
          }
        }
      }
    }
  }
}
