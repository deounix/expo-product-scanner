package expo.modules.productscanner

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Test

class LightStripTest {
  /** Anticlockwise from the upper right corner, with the way out at each. */
  private val square = LitOutline(
    points = floatArrayOf(10f, 0f, 0f, 0f, 0f, 10f, 10f, 10f),
    outward = floatArrayOf(1f, -1f, -1f, -1f, -1f, 1f, 1f, 1f),
  )

  @Test
  fun `a strip has two corners at each point and ends where it began`() {
    val corners = cornersAround(square, from = -1f, to = 2f, reuse = FloatArray(0))
    val first = floatArrayOf(9f, 1f, 12f, -2f)
    assertArrayEquals(first, corners.copyOfRange(0, 4), 0f)
    assertArrayEquals(floatArrayOf(1f, 1f, -2f, -2f), corners.copyOfRange(4, 8), 0f)
    assertArrayEquals(first, corners.copyOfRange(16, 20), 0f)
  }

  @Test
  fun `a wide strip does not fold where the outline bends inwards`() {
    // Along the x axis to 0 and then up the y axis, with the way out into the corner between them.
    val steps = 40
    val points = FloatArray(2 * steps)
    val outward = FloatArray(2 * steps)
    for (step in 0 until steps) {
      val isOnX = step < steps / 2
      points[2 * step + if (isOnX) 0 else 1] = 2f * if (isOnX) steps / 2 - step else step - steps / 2
      outward[2 * step + if (isOnX) 1 else 0] = 1f
    }
    val corners = cornersAround(LitOutline(points, outward).softened(), 0f, 16f, FloatArray(0))
    val farX = (steps / 4..steps / 2).map { corners[it * 4 + 2] }
    assertEquals(farX.sortedDescending(), farX)
  }

  @Test
  fun `the next frame uses the same memory`() {
    val corners = cornersAround(square, 0f, 1f, FloatArray(0))
    assertSame(corners, cornersAround(square, 0f, 2f, corners))
  }
}
