package expo.modules.productscanner

import android.os.SystemClock
import android.util.Size
import androidx.annotation.OptIn
import androidx.camera.camera2.Camera2Config
import androidx.camera.core.AspectRatio
import androidx.camera.core.CameraInfo
import androidx.camera.core.CameraSelector
import androidx.camera.core.CameraState
import androidx.camera.core.CameraXConfig
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ExperimentalCameraProviderConfiguration
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.lifecycle.awaitInstance
import androidx.camera.view.PreviewView
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.Observer
import java.util.concurrent.Executor

private val FRAME_SIZE = Size(1280, 720)

/** CameraX itself keeps trying for ten seconds. Another app rarely lets go of the camera that soon. */
private const val RETRY_MILLIS = 12_000L
private const val IN_USE_MILLIS = 2_000L

/** CameraX looks for a front camera at startup and retries for seconds on devices without one. */
@OptIn(ExperimentalCameraProviderConfiguration::class)
private val useBackCameraOnly: Unit by lazy {
  ProcessCameraProvider.configureInstance(
    CameraXConfig.Builder.fromConfig(Camera2Config.defaultConfig())
      .setAvailableCamerasLimiter(CameraSelector.DEFAULT_BACK_CAMERA)
      .build(),
  )
}

/** Shows the back camera in [previewView] and hands frames to [analyzer]. Main thread only. */
internal class Camera(
  private val previewView: PreviewView,
  private val executor: Executor,
  private val analyzer: ImageAnalysis.Analyzer,
  private val onError: (String) -> Unit,
) {
  private var session: Session? = null
  private var retrying: Runnable? = null
  private var reopening: Runnable? = null
  private val retries = CameraRetries()

  /** CameraX retries some failures by itself, so those count only when they last. */
  private val watchState = Observer<CameraState> { state ->
    val error = state.error
    when {
      error == null -> if (state.type != CameraState.Type.OPENING) stopWaiting()
      error.type == CameraState.ErrorType.CRITICAL -> {
        stopWaiting()
        reopenAfter(error)
      }
      retrying == null -> {
        val report = Runnable { onError(describe(error)) }
        retrying = report
        previewView.postDelayed(report, if (isInUse(error)) IN_USE_MILLIS else RETRY_MILLIS)
      }
    }
  }

  suspend fun start(owner: LifecycleOwner) {
    useBackCameraOnly
    val provider = ProcessCameraProvider.awaitInstance(previewView.context)
    val preview = Preview.Builder().setResolutionSelector(wideFrames(ResolutionStrategy.HIGHEST_AVAILABLE_STRATEGY)).build()
    val analysis = ImageAnalysis.Builder()
      .setResolutionSelector(
        wideFrames(ResolutionStrategy(FRAME_SIZE, ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER)),
      )
      .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
      .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_YUV_420_888)
      .build()
    preview.surfaceProvider = previewView.surfaceProvider
    analysis.setAnalyzer(executor, analyzer)

    // Another scanner view may still hold the camera while its screen animates away.
    provider.unbindAll()
    val camera = provider.bindToLifecycle(owner, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
    camera.cameraInfo.cameraState.observe(owner, watchState)
    session = Session(owner, provider, camera.cameraInfo, preview, analysis)
  }

  private fun reopenAfter(error: CameraState.StateError) {
    if (reopening != null) return
    val pause = retries.pauseAfter(error.code, SystemClock.elapsedRealtime())
    if (pause == null) {
      onError(describe(error))
      return
    }
    val reopen = Runnable {
      reopening = null
      session?.let(::reopen)
    }
    reopening = reopen
    previewView.postDelayed(reopen, pause)
  }

  private fun reopen(failed: Session) {
    val (owner, provider, _, preview, analysis) = failed
    provider.unbind(preview, analysis)
    try {
      provider.bindToLifecycle(owner, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
    } catch (_: IllegalArgumentException) {
      onError("The camera stopped working")
    }
  }

  fun stop() {
    val ending = session ?: return
    session = null
    ending.info.cameraState.removeObserver(watchState)
    stopWaiting()
    previewView.removeCallbacks(reopening)
    reopening = null
    ending.analysis.clearAnalyzer()
    ending.provider.unbind(ending.preview, ending.analysis)
  }

  private fun stopWaiting() {
    previewView.removeCallbacks(retrying)
    retrying = null
  }

  fun rotateTo(displayRotation: Int) {
    session?.analysis?.targetRotation = displayRotation
  }

  private data class Session(
    val owner: LifecycleOwner,
    val provider: ProcessCameraProvider,
    val info: CameraInfo,
    val preview: Preview,
    val analysis: ImageAnalysis,
  )
}

/** Preview and analysis share one shape, so the guide on screen covers what is analysed. */
private fun wideFrames(size: ResolutionStrategy): ResolutionSelector =
  ResolutionSelector.Builder()
    .setAspectRatioStrategy(AspectRatioStrategy(AspectRatio.RATIO_16_9, AspectRatioStrategy.FALLBACK_RULE_AUTO))
    .setResolutionStrategy(size)
    .build()

private fun isInUse(error: CameraState.StateError): Boolean =
  error.code == CameraState.ERROR_CAMERA_IN_USE || error.code == CameraState.ERROR_MAX_CAMERAS_IN_USE

private fun describe(error: CameraState.StateError): String = when (error.code) {
  CameraState.ERROR_CAMERA_IN_USE, CameraState.ERROR_MAX_CAMERAS_IN_USE -> "Another app is using the camera"
  CameraState.ERROR_CAMERA_DISABLED -> "The camera is disabled on this device"
  CameraState.ERROR_DO_NOT_DISTURB_MODE_ENABLED -> "Do Not Disturb is blocking the camera"
  else -> "The camera stopped working"
}
