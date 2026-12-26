package expo.modules.productscanner

import android.Manifest
import expo.modules.interfaces.permissions.PermissionsStatus
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine

class ProductScannerModule : Module() {
  private val lazyScanner = lazy {
    ProductScanner(appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost())
  }
  internal val scanner: ProductScanner by lazyScanner

  override fun definition() = ModuleDefinition {
    Name("ProductScanner")

    Constant("modelVersion") { MODEL_VERSION }

    Constant("comparableVersions") { COMPARABLE_VERSIONS }

    AsyncFunction("prepare") Coroutine { -> scanner.prepare() }

    AsyncFunction("describePhoto") Coroutine { uri: String -> scanner.describePhoto(uri) }

    AsyncFunction("describeViews") Coroutine { uri: String -> scanner.describeViews(uri) }

    AsyncFunction("loadProducts") { products: List<TaughtProduct> -> scanner.loadProducts(products) }

    AsyncFunction("putProduct") { product: TaughtProduct -> scanner.putProduct(product) }

    AsyncFunction("removeProduct") { productId: String -> scanner.removeProduct(productId) }

    AsyncFunction("closestTo") { embeddings: List<ByteArray>, exceptId: String? ->
      scanner.closestTo(embeddings, exceptId)
    }

    Function("scanNext") { scanner.scanNext() }

    Function("showAdded") { productId: String ->
      scanner.spotlight?.confirm(productId)
    }

    Function("skipBarcode") { code: String -> scanner.skipBarcode(code) }

    AsyncFunction("requestCameraAccess") Coroutine { -> requestCameraAccess() }

    OnDestroy {
      if (lazyScanner.isInitialized()) scanner.close()
    }

    View(ProductScannerView::class) {
      Events("onSighting", "onFraming", "onCameraError")

      Prop("active") { view: ProductScannerView, active: Boolean -> view.setActive(active) }

      Prop("task") { view: ProductScannerView, task: ScannerTask -> view.task = task }

      Prop("lightColor") { view: ProductScannerView, color: String -> view.setLightColor(color) }

      Prop("shadeColor") { view: ProductScannerView, color: String -> view.setShadeColor(color) }

      AsyncFunction("takePhoto") Coroutine { view: ProductScannerView -> view.takePhoto() }

      OnViewDestroys { view: ProductScannerView -> view.setActive(false) }
    }
  }

  private suspend fun requestCameraAccess(): Boolean {
    val permissions = appContext.permissions ?: throw Exceptions.PermissionsModuleNotFound()
    // Asking opens a system screen even with access, and leaving the app at that moment counts as a no.
    if (permissions.hasGrantedPermissions(Manifest.permission.CAMERA)) return true
    return suspendCancellableCoroutine { waiting ->
      permissions.askForPermissions(
        { answers -> waiting.resume(answers[Manifest.permission.CAMERA]?.status == PermissionsStatus.GRANTED) },
        Manifest.permission.CAMERA,
      )
    }
  }
}
