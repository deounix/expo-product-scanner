package expo.modules.productscanner

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.Rect

/** Coarse, but the edges of the holes lie under the lines around the products. */
private const val MASK_SIDE = 128

/** Darkens the whole preview except for the products in the guide. */
internal class Shade {
  // One may still be on its way to the GPU while the next is drawn.
  private val masks = List(2) { Bitmap.createBitmap(MASK_SIDE, MASK_SIDE, Bitmap.Config.ALPHA_8) }
  private var turn = 0
  private val hole = Path()
  private val cut = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_OUT)
  }
  private val paint = Paint(Paint.FILTER_BITMAP_FLAG)

  /** Each hole is an outline on screen, and how far open it is from 0 to 1. */
  fun draw(canvas: Canvas, guide: Rect, color: Int, holes: List<Pair<FloatArray, Float>>) {
    turn = (turn + 1) % masks.size
    paint.color = color
    canvas.drawBitmap(maskWith(holes, guide), null, guide, paint)

    val width = canvas.width
    fun darken(left: Int, top: Int, right: Int, bottom: Int) =
      canvas.drawRect(left.toFloat(), top.toFloat(), right.toFloat(), bottom.toFloat(), paint)
    darken(0, 0, width, guide.top)
    darken(0, guide.top, guide.left, guide.bottom)
    darken(guide.right, guide.top, width, guide.bottom)
    darken(0, guide.bottom, width, canvas.height)
  }

  private fun maskWith(holes: List<Pair<FloatArray, Float>>, guide: Rect): Bitmap {
    val mask = masks[turn]
    val canvas = Canvas(mask)
    canvas.drawColor(Color.BLACK, PorterDuff.Mode.SRC)
    canvas.scale(MASK_SIDE / guide.width().toFloat(), MASK_SIDE / guide.height().toFloat())
    canvas.translate(-guide.left.toFloat(), -guide.top.toFloat())
    for ((outline, open) in holes) {
      hole.rewind()
      hole.moveTo(outline[0], outline[1])
      for (x in 2 until outline.size step 2) hole.lineTo(outline[x], outline[x + 1])
      hole.close()
      cut.alpha = (open * 255).toInt()
      canvas.drawPath(hole, cut)
    }
    return mask
  }
}
