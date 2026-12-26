package expo.modules.productscanner

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.RectF
import android.util.Size
import android.widget.FrameLayout
import androidx.camera.core.ImageProxy
import androidx.camera.core.InitializationException
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import expo.modules.productscanner.rust.Spotlight
import java.util.concurrent.atomic.AtomicReference
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Job
import kotlinx.coroutines.completeWith
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull

private const val FRAME_TIMEOUT_MILLIS = 3_000L

internal class ProductScannerView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  // PreviewView adds its surface after React Native's layout pass.
  override val shouldUseAndroidLayout = true

  @Volatile
  var task = ScannerTask.SCAN
    set(value) {
      if (value != field) startOver()
      field = value
    }

  @Volatile
  private var isActive = false

  @Volatile
  private var previewSize = Size(0, 0)

  private val onSighting by EventDispatcher<SightingEvent>()
  private val onFraming by EventDispatcher<FramingEvent>()
  private val onCameraError by EventDispatcher<CameraErrorEvent>()

  private val scanner = appContext.registry.getModule<ProductScannerModule>()?.scanner
    ?: throw ScannerNotLoadedException()
  private val previewView = PreviewView(context)
  private val spotlight = Spotlight()
  private val glow = ProductGlow(context, spotlight)
  private val camera = Camera(previewView, scanner.worker, ::handle) { onCameraError(CameraErrorEvent(it)) }
  private var starting: Job? = null
  private val photoTurn = Mutex()
  private val photoRequest = AtomicReference<CompletableDeferred<ProductPhoto>?>()

  /** Drops what was still on its way here when the camera stopped or got another task. */
  private val listener = object : ScanListener {
    override fun onSighting(sighting: SightingEvent) = whileActive { onSighting.invoke(sighting) }

    override fun onFraming(framing: FramingEvent) = whileActive { onFraming.invoke(framing) }

    override fun onLight(guide: RectF) = whileActive { glow.update(guide) }

    private fun whileActive(report: () -> Unit) {
      val asked = task
      post { if (isActive && task == asked) report() }
    }
  }

  init {
    val layers = FrameLayout(context)
    layers.addView(previewView)
    layers.addView(glow)
    addView(layers, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
  }

  fun setLightColor(color: String) {
    glow.productColor = Color.parseColor(color)
  }

  fun setShadeColor(color: String) {
    glow.shadeColor = Color.parseColor(color)
  }

  fun setActive(active: Boolean) {
    if (active && !isActive) startOver()
    isActive = active
    starting?.cancel()
    if (active) {
      scanner.spotlight = spotlight
      starting = appContext.mainQueue.launch { startCamera() }
    } else {
      if (scanner.spotlight === spotlight) scanner.spotlight = null
      camera.stop()
      scanner.goDark(spotlight, glow::postInvalidate)
    }
  }

  suspend fun takePhoto(): ProductPhoto = photoTurn.withLock {
    scanner.prepare()
    val photo = CompletableDeferred<ProductPhoto>()
    photoRequest.set(photo)
    withTimeoutOrNull(FRAME_TIMEOUT_MILLIS) { photo.await() }?.let { return@withLock it }
    if (photoRequest.compareAndSet(photo, null)) throw NoCameraFrameException()
    // A frame came. Describing it takes a slow phone longer.
    photo.await()
  }

  override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
    super.onSizeChanged(width, height, oldWidth, oldHeight)
    previewSize = Size(width, height)
  }

  override fun onConfigurationChanged(newConfig: Configuration?) {
    super.onConfigurationChanged(newConfig)
    display?.let { camera.rotateTo(it.rotation) }
  }

  private fun startOver() = scanner.startAfresh(spotlight, glow::postInvalidate)

  private suspend fun startCamera() {
    if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
      onCameraError(CameraErrorEvent("Camera access is off"))
      return
    }
    val owner = appContext.currentActivity as? LifecycleOwner
    if (owner == null) {
      onCameraError(CameraErrorEvent("The camera could not start"))
      return
    }
    try {
      camera.start(owner)
    } catch (_: InitializationException) {
      onCameraError(CameraErrorEvent("The camera could not start"))
    } catch (_: IllegalArgumentException) {
      onCameraError(CameraErrorEvent("This device has no suitable back camera"))
    }
  }

  private fun handle(frame: ImageProxy) {
    frame.use {
      val request = photoRequest.getAndSet(null)
      if (request != null) {
        request.completeWith(runCatching { scanner.photograph(frame) })
        return
      }
      val preview = previewSize
      if (!isActive || preview.width == 0 || preview.height == 0) return
      scanner.scan(frame, preview, task, spotlight, listener)
    }
  }
}

internal class NoCameraFrameException : CodedException("The camera gave no picture. Is it on?")

internal class ScannerNotLoadedException : CodedException("The ProductScanner module is not loaded")
