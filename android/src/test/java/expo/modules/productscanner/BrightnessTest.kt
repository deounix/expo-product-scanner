package expo.modules.productscanner

import org.junit.Assert.assertEquals
import org.junit.Test

class BrightnessTest {
  @Test
  fun `takes every sixteenth green value of a planar picture`() {
    val greens = FloatArray(32) { at -> if (at < 16) 1f else -1f }
    val brightness = (FloatArray(32) + greens + FloatArray(32)).brightness()
    assertEquals(listOf(255, 0), List(brightness.remaining()) { at -> brightness.get(at).toInt() and 0xFF })
  }
}
