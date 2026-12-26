package expo.modules.productscanner

import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader

private const val MARGIN = 0.04f

/** The product alone on white, in the middle of a square picture of the same size. */
internal fun cutOut(photo: Bitmap, edge: List<Float>): Bitmap {
  val side = photo.width.toFloat()
  val outline = smoothOutline(edge, side)
  val product = RectF().also { outline.computeBounds(it, true) }
  val placed = Matrix().apply {
    setRectToRect(product, RectF(0f, 0f, side, side).apply { inset(side * MARGIN, side * MARGIN) }, Matrix.ScaleToFit.CENTER)
  }
  val pixels = BitmapShader(photo, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply { setLocalMatrix(placed) }
  outline.transform(placed)

  val picture = Bitmap.createBitmap(photo.width, photo.height, Bitmap.Config.ARGB_8888)
  picture.eraseColor(Color.WHITE)
  Canvas(picture).drawPath(
    outline,
    Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply { shader = pixels },
  )
  return picture
}
