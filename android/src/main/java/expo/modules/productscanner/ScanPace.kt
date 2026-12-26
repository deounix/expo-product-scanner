package expo.modules.productscanner

import android.content.Context
import android.os.Build
import android.os.PowerManager

private const val COOL_GAP_MILLIS = 120L
private const val WARM_GAP_MILLIS = 350L
private const val HOT_GAP_MILLIS = 1_000L

/** Asking the system for its temperature is too slow to do for every frame. */
private const val HEAT_LASTS_MILLIS = 1_000L

/** Spaces out the expensive work, more so when the phone is hot. Not thread-safe. */
internal class ScanPace(context: Context) {
  private val power = context.getSystemService(PowerManager::class.java)
  private var lastStart = 0L
  private var gap = COOL_GAP_MILLIS
  private var measuredAt: Long? = null

  /** On a warm phone the looks come too slowly to light anything up, and following it costs heat. */
  fun canFollow(now: Long): Boolean = gap(now) == COOL_GAP_MILLIS

  /** How long work that nobody waits for should pause, so that the phone can cool down. From any thread. */
  val restMillis: Long get() = gapForHeat().let { if (it == COOL_GAP_MILLIS) 0 else it }

  fun isDue(now: Long): Boolean {
    if (now - lastStart < COOL_GAP_MILLIS || now - lastStart < gap(now)) return false
    lastStart = now
    return true
  }

  private fun gap(now: Long): Long {
    if (measuredAt?.let { now - it < HEAT_LASTS_MILLIS } != true) {
      gap = gapForHeat()
      measuredAt = now
    }
    return gap
  }

  private fun gapForHeat(): Long {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return COOL_GAP_MILLIS
    val heat = power.currentThermalStatus
    return when {
      heat >= PowerManager.THERMAL_STATUS_SEVERE -> HOT_GAP_MILLIS
      heat >= PowerManager.THERMAL_STATUS_MODERATE -> WARM_GAP_MILLIS
      else -> COOL_GAP_MILLIS
    }
  }
}
