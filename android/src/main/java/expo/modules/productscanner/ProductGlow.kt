package expo.modules.productscanner

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Rect
import android.graphics.RectF
import android.provider.Settings
import android.view.View
import expo.modules.productscanner.rust.LightKind
import expo.modules.productscanner.rust.Spotlight
import expo.modules.productscanner.rust.lightStyle
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Draws what [spotlight] lights up over the preview. */
internal class ProductGlow(context: Context, private val spotlight: Spotlight) : View(context) {
  var productColor = Color.WHITE
    set(value) {
      if (value != field) lines = null
      field = value
    }

  var shadeColor = Color.BLACK
    set(value) {
      if (value != field) lines = null
      field = value
    }

  private val density = resources.displayMetrics.density
  private val style = lightStyle()
  private var lines: LightLines? = null
  private val shade = Shade()
  private val guide = Rect()
  private val again = Runnable { invalidate() }
  private var isCalm = false

  init {
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
  }

  fun update(guide: RectF) {
    // Between pixels there would be a seam around the guide.
    guide.round(this.guide)
    invalidate()
  }

  override fun onWindowVisibilityChanged(visibility: Int) {
    super.onWindowVisibilityChanged(visibility)
    val pace = Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f)
    isCalm = pace == 0f
  }

  override fun onDetachedFromWindow() {
    removeCallbacks(again)
    super.onDetachedFromWindow()
  }

  override fun onDraw(canvas: Canvas) {
    removeCallbacks(again)
    if (guide.isEmpty) return
    val drawing = spotlight.draw(guide.width() / density, isCalm)
    val lights = drawing.lights.map { it to LitOutline(it.line.onScreen(), it.outward.toFloats()) }
    val products = lights.filter { (light) -> light.kind == LightKind.PRODUCT }
    if (drawing.dim > 0) {
      val holes = products.map { (light, outline) -> outline.points to light.alpha }
      shade.draw(canvas, guide, shadeColor.withAlpha(drawing.dim), holes)
    }
    val lines = lines ?: LightLines(style, productColor, shadeColor, density).also { lines = it }
    // All halos come first, or one would lie on the line of the product next to it.
    for ((light, outline) in products) lines.drawHalo(canvas, outline, light.alpha)
    for ((light, outline) in lights) {
      when (light.kind) {
        LightKind.PRODUCT -> lines.drawProduct(canvas, outline, light.alpha)
        LightKind.DOUBTFUL -> lines.drawDashes(canvas, outline, light.dashes.toInt(), light.alpha)
        LightKind.STRANGER -> lines.drawCorners(canvas, outline.points, light.alpha)
      }
      for (ring in light.rings) {
        val line = LitOutline(ring.line.onScreen(), outline.outward)
        lines.drawRing(canvas, line, ring.width, light.alpha * ring.alpha)
      }
    }
    for ((light) in lights) {
      light.tick?.let { lines.drawTick(canvas, it, guide.left, guide.top, light.alpha) }
    }
    drawing.againInMillis?.let { postDelayed(again, it.toLong()) }
  }

  private fun ByteArray.onScreen(): FloatArray {
    val points = toFloats()
    for (at in points.indices) {
      points[at] = points[at] * density + if (at % 2 == 0) guide.left else guide.top
    }
    return points
  }
}

private fun ByteArray.toFloats(): FloatArray {
  val floats = FloatArray(size / Float.SIZE_BYTES)
  ByteBuffer.wrap(this).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer().get(floats)
  return floats
}
