package expo.modules.productscanner

import androidx.camera.core.ImageProxy
import expo.modules.productscanner.rust.Square
import java.nio.ByteBuffer
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Cuts the guide square, or a part of it, out of a camera frame as upright planar RGB in -1..1.
 * Not thread-safe: buffers are reused.
 */
internal class FrameCrop(private val side: Int) {
  private val pixels = side * side
  private val rgb = FloatArray(3 * pixels)
  private var luma = ByteArray(0)
  private var blue = ByteArray(0)
  private var red = ByteArray(0)
  private var lumaTaps = Taps(2, side)
  private var chromaTaps = Taps(2, side)

  /** The result is overwritten by the next call. */
  fun read(image: ImageProxy, part: Square = WHOLE_SQUARE): FloatArray {
    val guide = guideSide(image.width, image.height)
    val turned = part.beforeTurning(image.imageInfo.rotationDegrees)
    // Even edges keep the half-size chroma planes lined up with luma.
    val square = (guide * turned.side).roundToInt() and 1.inv()
    val left = (image.width - guide) / 2 + (guide * turned.x).roundToInt() and 1.inv()
    val top = (image.height - guide) / 2 + (guide * turned.y).roundToInt() and 1.inv()
    if (lumaTaps.length != square) resize(square)

    val (y, u, v) = image.planes
    val chromaStep = u.pixelStride
    luma = y.copySquare(left, top, square, luma)
    blue = u.copySquare(left / 2, top / 2, square / 2, blue)
    red = v.copySquare(left / 2, top / 2, square / 2, red)
    convert(chromaStep, Placement.of(image.imageInfo.rotationDegrees, side))
    return rgb
  }

  private fun resize(square: Int) {
    lumaTaps = Taps(square, side)
    chromaTaps = Taps(square / 2, side)
  }

  private fun convert(chromaStep: Int, placement: Placement) {
    val lumaRow = lumaTaps.length
    val chromaRow = (chromaTaps.length - 1) * chromaStep + 1
    for (row in 0 until side) {
      val lumaStart = lumaTaps.first[row] * lumaRow
      val lumaBelow = lumaTaps.weight[row]
      val chromaStart = chromaTaps.first[row] * chromaRow
      val chromaBelow = chromaTaps.weight[row]
      var out = placement.origin + row * placement.perRow
      for (column in 0 until side) {
        val lumaAt = lumaStart + lumaTaps.first[column]
        val chromaAt = chromaStart + chromaTaps.first[column] * chromaStep
        val chromaRight = chromaTaps.weight[column]
        val y = blend(luma, lumaAt, 1, lumaRow, lumaTaps.weight[column], lumaBelow) * UNIT - 1f
        val u = blend(blue, chromaAt, chromaStep, chromaRow, chromaRight, chromaBelow) * UNIT - CHROMA_ZERO
        val v = blend(red, chromaAt, chromaStep, chromaRow, chromaRight, chromaBelow) * UNIT - CHROMA_ZERO
        // Camera frames are full-range BT.601.
        rgb[out] = (y + 1.402f * v).coerceIn(-1f, 1f)
        rgb[out + pixels] = (y - 0.344136f * u - 0.714136f * v).coerceIn(-1f, 1f)
        rgb[out + 2 * pixels] = (y + 1.772f * u).coerceIn(-1f, 1f)
        out += placement.perColumn
      }
    }
  }
}

/** Every so many pixels tell well enough how light a picture is. */
private const val BRIGHTNESS_STEP = 16

/** Green makes up most of what the eye takes for brightness. */
internal fun FloatArray.brightness(): ByteBuffer {
  val pixels = size / 3
  val brightness = ByteBuffer.allocateDirect(pixels / BRIGHTNESS_STEP)
  for (at in pixels until 2 * pixels step BRIGHTNESS_STEP) {
    brightness.put(((this[at] + 1f) * 127.5f).toInt().toByte())
  }
  brightness.clear()
  return brightness
}

private const val ONE = 256
private const val UNIT = 1f / (ONE * ONE * 127.5f)
private const val CHROMA_ZERO = 128f / 127.5f

private fun blend(plane: ByteArray, at: Int, step: Int, row: Int, right: Int, below: Int): Int {
  val under = at + row
  val upper = plane.level(at) * (ONE - right) + plane.level(at + step) * right
  val lower = plane.level(under) * (ONE - right) + plane.level(under + step) * right
  return upper * (ONE - below) + lower * below
}

private fun ByteArray.level(at: Int): Int = this[at].toInt() and 0xFF

private fun ImageProxy.PlaneProxy.copySquare(left: Int, top: Int, size: Int, reuse: ByteArray): ByteArray {
  val row = (size - 1) * pixelStride + 1
  val copy = if (reuse.size == row * size) reuse else ByteArray(row * size)
  val source = buffer.duplicate()
  for (line in 0 until size) {
    source.position((top + line) * rowStride + left * pixelStride)
    source.get(copy, line * row, row)
  }
  return copy
}

/** For each output pixel, the first of two source pixels and the weight of the second. */
private class Taps(val length: Int, outputs: Int) {
  val first = IntArray(outputs)
  val weight = IntArray(outputs)

  init {
    for (output in 0 until outputs) {
      val centre = ((output + 0.5f) * length / outputs - 0.5f).coerceIn(0f, length - 1f)
      first[output] = min(centre.toInt(), length - 2)
      weight[output] = ((centre - first[output]) * ONE + 0.5f).toInt()
    }
  }
}

/** Where a sensor row and column land in the upright square. */
private class Placement(val origin: Int, val perRow: Int, val perColumn: Int) {
  companion object {
    fun of(rotationDegrees: Int, side: Int): Placement = when (rotationDegrees) {
      90 -> Placement(origin = side - 1, perRow = -1, perColumn = side)
      180 -> Placement(origin = side * side - 1, perRow = -side, perColumn = -1)
      270 -> Placement(origin = (side - 1) * side, perRow = 1, perColumn = -side)
      else -> Placement(origin = 0, perRow = side, perColumn = 1)
    }
  }
}
