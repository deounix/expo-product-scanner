package expo.modules.productscanner

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import androidx.core.net.toUri
import expo.modules.kotlin.exception.CodedException
import java.nio.ByteBuffer

private const val RGBA_BYTES = 4

internal fun openSavedPhoto(uri: String): Bitmap =
  BitmapFactory.decodeFile(uri.toUri().path) ?: throw UnreadablePhotoException()

internal fun Bitmap.toRgba(side: Int): ByteBuffer {
  val rgba = ByteBuffer.allocateDirect(side * side * RGBA_BYTES)
  Bitmap.createScaledBitmap(this, side, side, true).copyPixelsToBuffer(rgba)
  rgba.clear()
  return rgba
}

/** Planar RGB in -1..1, the way [FrameCrop] reads it from a frame. */
internal fun ByteBuffer.toPlanarRgb(): FloatArray {
  val pixels = capacity() / RGBA_BYTES
  return FloatArray(3 * pixels) { at ->
    val level = get(at % pixels * RGBA_BYTES + at / pixels).toInt() and 0xFF
    level / 127.5f - 1f
  }
}

/** The other way round. */
internal fun FloatArray.toBitmap(side: Int): Bitmap {
  val pixels = side * side
  val colors = IntArray(pixels) { at ->
    Color.rgb(this[at].toLevel(), this[at + pixels].toLevel(), this[at + 2 * pixels].toLevel())
  }
  return Bitmap.createBitmap(colors, side, side, Bitmap.Config.ARGB_8888)
}

private fun Float.toLevel(): Int = ((this + 1f) * 127.5f + 0.5f).toInt()

internal class UnreadablePhotoException : CodedException("The saved photo cannot be read")
