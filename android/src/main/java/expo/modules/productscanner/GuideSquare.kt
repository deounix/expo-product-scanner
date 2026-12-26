package expo.modules.productscanner

import android.graphics.RectF
import android.util.Size
import expo.modules.productscanner.rust.Square
import kotlin.math.max
import kotlin.math.min

internal val WHOLE_SQUARE = Square(x = 0f, y = 0f, side = 1f)

/** The side of the centred square the user lines a product up with, in pixels of a frame. */
internal fun guideSide(width: Int, height: Int): Int = min(width, height) * 7 / 10 and 1.inv()

/**
 * Where a point of the middle square of a frame, as wide as its short side, is in the guide: from 0 to 1, or
 * outside of that when it is beside the guide.
 */
internal fun shareOfGuide(at: Float, shortSide: Int): Float {
  val guide = guideSide(shortSide, shortSide)
  return (at - (shortSide - guide) / 2f) / guide
}

/** Where the guide lies on screen: the preview is scaled to fill its view and cropped evenly. */
internal fun guideOnScreen(uprightFrame: Size, preview: Size): RectF {
  val scale = max(
    preview.width.toFloat() / uprightFrame.width,
    preview.height.toFloat() / uprightFrame.height,
  )
  val side = guideSide(uprightFrame.width, uprightFrame.height) * scale
  val left = (preview.width - side) / 2
  val top = (preview.height - side) / 2
  return RectF(left, top, left + side, top + side)
}

/** The same part of the guide in a frame that has to be turned clockwise by [degrees] to be upright. */
internal fun Square.beforeTurning(degrees: Int): Square = when (degrees) {
  90 -> Square(x = y, y = 1 - x - side, side = side)
  180 -> Square(x = 1 - x - side, y = 1 - y - side, side = side)
  270 -> Square(x = 1 - y - side, y = x, side = side)
  else -> this
}
