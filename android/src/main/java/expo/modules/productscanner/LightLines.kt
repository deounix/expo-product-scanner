package expo.modules.productscanner

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import expo.modules.productscanner.rust.LightStyle
import expo.modules.productscanner.rust.Tick

private const val HALO_WIDTH = 16f
private const val HALO_ALPHA = 0.6f

/** Left transparent beside a line, in dp. */
private const val ROOM = 1f

/** About as long as a dash and its gap get on screen, in dp. */
private const val DASH_LENGTH = 26f

/** What rings are painted with. They are stretched a little to their own width. */
private const val RING_WIDTH = 6f

private const val TICK_RIM = 2f

/** Everything a light is drawn with, in the colours of the app. */
internal class LightLines(private val style: LightStyle, color: Int, dark: Int, private val density: Float) {
  private val casing = dark.withAlpha(style.casingAlpha)
  private val margin = style.casingWidth + ROOM
  private val halo = LightStrip.halo(color, HALO_ALPHA, HALO_WIDTH, density)
  private val product = LightStrip.unbroken(
    cased(style.productWidth, color),
    -margin,
    style.productWidth + margin,
    density,
  )
  private val ring = LightStrip.unbroken(
    listOf(Band(-RING_WIDTH / 2, RING_WIDTH / 2, color)),
    -RING_WIDTH / 2 - ROOM,
    RING_WIDTH / 2 + ROOM,
    density,
  )
  private val dashes = HashMap<Int, LightStrip>()

  private val strip = Paint(Paint.FILTER_BITMAP_FLAG)
  private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeCap = Paint.Cap.ROUND
    strokeJoin = Paint.Join.ROUND
  }
  private val disc = Paint(Paint.ANTI_ALIAS_FLAG)
  private val path = Path()
  private val tickColor = color
  private val tickInk = dark

  fun drawHalo(canvas: Canvas, outline: LitOutline, alpha: Float) {
    // It starts under the line, so nothing shows between the two.
    val start = style.productWidth - ROOM
    draw(halo, canvas, outline.softened(), start, start + HALO_WIDTH, alpha)
  }

  fun drawProduct(canvas: Canvas, outline: LitOutline, alpha: Float) =
    draw(product, canvas, outline, -margin, style.productWidth + margin, alpha)

  fun drawDashes(canvas: Canvas, outline: LitOutline, count: Int, alpha: Float) {
    val (from, to) = -margin to style.markWidth + margin
    val strip = dashes.getOrPut(count) {
      LightStrip.dashed(cased(style.markWidth, Color.WHITE), from, to, density, count, DASH_LENGTH, style.dashShare)
    }
    draw(strip, canvas, outline, from, to, alpha)
  }

  fun drawRing(canvas: Canvas, outline: LitOutline, width: Float, alpha: Float) {
    val half = width / 2 + ROOM
    draw(ring, canvas, outline, -half, half, alpha)
  }

  /** Three points for each corner. */
  fun drawCorners(canvas: Canvas, points: FloatArray, alpha: Float) {
    path.rewind()
    for (at in points.indices step 6) path.addLine(points, at)
    stroke(canvas, casing, style.markWidth + 2 * style.casingWidth, alpha)
    stroke(canvas, Color.WHITE, style.markWidth, alpha)
  }

  /** [left] and [top] are where the guide starts. */
  fun drawTick(canvas: Canvas, tick: Tick, left: Int, top: Int, alpha: Float) {
    val opacity = alpha * tick.alpha
    val scale = tick.size * density
    val save = canvas.save()
    canvas.translate(left + tick.x * density, top + tick.y * density)
    canvas.scale(scale, scale)
    disc.color = tickInk.withAlpha(opacity)
    canvas.drawCircle(0f, 0f, style.tickRadius + TICK_RIM, disc)
    disc.color = tickColor.withAlpha(opacity)
    canvas.drawCircle(0f, 0f, style.tickRadius, disc)
    path.rewind()
    path.addLine(FloatArray(style.tick.size) { style.tick[it] * style.tickRadius }, 0)
    line.color = tickInk.withAlpha(opacity)
    line.strokeWidth = style.tickWidth
    canvas.drawPath(path, line)
    canvas.restoreToCount(save)
  }

  private fun draw(what: LightStrip, canvas: Canvas, outline: LitOutline, from: Float, to: Float, alpha: Float) {
    strip.alpha = (alpha * 255).toInt()
    what.draw(canvas, outline, from * density, to * density, strip)
  }

  private fun stroke(canvas: Canvas, color: Int, width: Float, alpha: Float) {
    line.color = color.withAlpha(Color.alpha(color) / 255f * alpha)
    line.strokeWidth = width * density
    canvas.drawPath(path, line)
  }

  private fun cased(width: Float, color: Int) = listOf(
    Band(-style.casingWidth, width + style.casingWidth, casing),
    Band(0f, width, color),
  )
}

/** Three points, from [start] on. */
private fun Path.addLine(points: FloatArray, start: Int) {
  moveTo(points[start], points[start + 1])
  lineTo(points[start + 2], points[start + 3])
  lineTo(points[start + 4], points[start + 5])
}
