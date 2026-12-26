package expo.modules.productscanner

import expo.modules.productscanner.rust.Square
import org.junit.Assert.assertEquals
import org.junit.Test

class GuideSquareTest {
  /** Low and to the left when the phone is held upright. */
  private val part = Square(x = 0f, y = 0.5f, side = 0.25f)

  @Test
  fun `finds a part again in a sideways frame`() {
    assertEquals(Square(x = 0.5f, y = 0.75f, side = 0.25f), part.beforeTurning(90))
    assertEquals(Square(x = 0.75f, y = 0.25f, side = 0.25f), part.beforeTurning(180))
    assertEquals(Square(x = 0.25f, y = 0f, side = 0.25f), part.beforeTurning(270))
    assertEquals(part, part.beforeTurning(0))
  }

  @Test
  fun `the whole square is the same whichever way it is turned`() {
    for (degrees in listOf(0, 90, 180, 270)) assertEquals(WHOLE_SQUARE, WHOLE_SQUARE.beforeTurning(degrees))
  }

  @Test
  fun `the guide is an even share of the short side`() {
    assertEquals(504, guideSide(1280, 720))
    assertEquals(504, guideSide(720, 1280))
  }

  @Test
  fun `a point is measured from the upper left corner of the guide`() {
    // The guide takes 504 of 720 pixels, so it starts at 108.
    assertEquals(0f, shareOfGuide(108f, 720), 0.001f)
    assertEquals(0.5f, shareOfGuide(360f, 720), 0.001f)
    assertEquals(1f, shareOfGuide(612f, 720), 0.001f)
    assertEquals(-0.1f, shareOfGuide(57.6f, 720), 0.001f)
  }
}
