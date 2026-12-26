package expo.modules.productscanner

import androidx.camera.core.CameraState

/** Together with the three seconds CameraX gives each try, this outlasts a phone that is busy for a moment. */
private val PAUSES_MILLIS = listOf(1_000L, 2_000L, 4_000L)

/** A failure this long after the one before has nothing to do with it. */
private const val FORGOTTEN_AFTER_MILLIS = 30_000L

/** Only the user can do something about these. */
private val LASTING = setOf(
  CameraState.ERROR_STREAM_CONFIG,
  CameraState.ERROR_CAMERA_DISABLED,
  CameraState.ERROR_DO_NOT_DISTURB_MODE_ENABLED,
  CameraState.ERROR_CAMERA_REMOVED,
)

/** How long to wait before opening a camera that failed once more. */
internal class CameraRetries {
  private var failures = 0
  private var failedAt = 0L

  /** Null when it is time to tell the user. */
  fun pauseAfter(error: Int, now: Long): Long? {
    if (now - failedAt > FORGOTTEN_AFTER_MILLIS) failures = 0
    failedAt = now
    if (error in LASTING) return null
    val pause = PAUSES_MILLIS.getOrNull(failures) ?: return null
    failures += 1
    return pause
  }
}
