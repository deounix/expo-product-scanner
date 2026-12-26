package expo.modules.productscanner

import androidx.camera.core.CameraState.ERROR_CAMERA_DISABLED
import androidx.camera.core.CameraState.ERROR_CAMERA_FATAL_ERROR
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class CameraRetriesTest {
  private val retries = CameraRetries()

  private fun failAt(vararg seconds: Int) =
    seconds.map { retries.pauseAfter(ERROR_CAMERA_FATAL_ERROR, it * 1_000L) }

  @Test
  fun `waits longer each time, and then gives up`() {
    assertEquals(listOf(1_000L, 2_000L, 4_000L, null), failAt(100, 104, 109, 116))
  }

  @Test
  fun `starts over when the camera worked for a while in between`() {
    failAt(100, 104, 109)
    assertEquals(listOf(1_000L), failAt(140))
  }

  @Test
  fun `does not try again when only the user can help`() {
    assertNull(retries.pauseAfter(ERROR_CAMERA_DISABLED, 100_000L))
  }
}
