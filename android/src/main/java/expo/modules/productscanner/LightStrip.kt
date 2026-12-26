package expo.modules.productscanner

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import kotlin.math.ceil

/** The outline of a thing on screen and the way out at each point, as pairs of x and y in pixels. */
internal class LitOutline(val points: FloatArray, val outward: FloatArray) {
  /**
   * Turns the ways out only slowly from one point to the next. A wide strip would fold over itself where
   * the outline bends inwards.
   */
  fun softened(): LitOutline {
    val soft = FloatArray(outward.size) { at ->
      var sum = 0f
      for (step in -SOFT_STEPS..SOFT_STEPS) sum += outward[Math.floorMod(at + 2 * step, outward.size)]
      sum / (2 * SOFT_STEPS + 1)
    }
    return LitOutline(points, soft)
  }
}

private const val SOFT_STEPS = 8

/** A colour between two distances from an outline, in dp. */
internal class Band(val from: Float, val to: Float, val color: Int)

private const val DASH_ROWS = 48

/**
 * Bends a small picture around an outline: its columns are what the light looks like straight across the
 * line, and its rows go along the line. That is a few hundred triangles for the GPU, while a path would have
 * to be filled again every time it moves.
 */
internal class LightStrip(private val picture: Bitmap) {
  private var corners = FloatArray(0)

  /** Covers everything between two distances from the outline, in pixels. */
  fun draw(canvas: Canvas, outline: LitOutline, from: Float, to: Float, paint: Paint) {
    val steps = outline.points.size / 2
    corners = cornersAround(outline, from, to, corners)
    canvas.drawBitmapMesh(picture, 1, steps, corners, 0, null, 0, paint)
  }

  companion object {
    /** Triangles have hard edges, so the bands should leave some room on both sides. */
    fun unbroken(bands: List<Band>, from: Float, to: Float, density: Float): LightStrip {
      val picture = Bitmap.createBitmap(ceil((to - from) * density).toInt(), 1, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(picture)
      canvas.scale(picture.width / (to - from), 1f)
      canvas.translate(-from, 0f)
      val paint = Paint(Paint.ANTI_ALIAS_FLAG)
      for (band in bands) {
        paint.color = band.color
        canvas.drawRect(band.from, 0f, band.to, 1f, paint)
      }
      return LightStrip(picture)
    }

    /** Each dash with its gap is about [length] dp long, and [share] of that is the dash. */
    fun dashed(
      bands: List<Band>,
      from: Float,
      to: Float,
      density: Float,
      count: Int,
      length: Float,
      share: Float,
    ): LightStrip {
      val columns = ceil((to - from) * density).toInt()
      val picture = Bitmap.createBitmap(columns, count * DASH_ROWS, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(picture)
      canvas.scale(columns / (to - from), DASH_ROWS / length)
      canvas.translate(-from, 0f)
      val paint = Paint(Paint.ANTI_ALIAS_FLAG)
      val widest = bands.maxOf { it.to - it.from }
      repeat(count) { dash ->
        val middle = (dash + 0.5f) * length
        for (band in bands) {
          val width = band.to - band.from
          val half = (length * share - widest + width) / 2
          paint.color = band.color
          canvas.drawRoundRect(band.from, middle - half, band.to, middle + half, width / 2, width / 2, paint)
        }
      }
      return LightStrip(picture)
    }

    /** Strongest at the line and gone at the end. */
    fun halo(color: Int, alpha: Float, width: Float, density: Float): LightStrip {
      val pixels = ceil(width * density).toInt()
      val picture = Bitmap.createBitmap(pixels, 1, Bitmap.Config.ARGB_8888)
      for (x in 0 until pixels) {
        val left = 1 - (x + 0.5f) / pixels
        picture.setPixel(x, 0, color.withAlpha(alpha * left * left))
      }
      return LightStrip(picture)
    }
  }
}

/** Two corners for each point, and the first ones again at the end. */
internal fun cornersAround(outline: LitOutline, from: Float, to: Float, reuse: FloatArray): FloatArray {
  val steps = outline.points.size / 2
  val size = (steps + 1) * 4
  val corners = if (reuse.size == size) reuse else FloatArray(size)
  for (row in 0..steps) {
    val point = row % steps * 2
    for (axis in 0..1) {
      val at = outline.points[point + axis]
      val outward = outline.outward[point + axis]
      corners[row * 4 + axis] = at + outward * from
      corners[row * 4 + 2 + axis] = at + outward * to
    }
  }
  return corners
}

internal fun Int.withAlpha(alpha: Float): Int =
  Color.argb((alpha * 255).toInt(), Color.red(this), Color.green(this), Color.blue(this))
