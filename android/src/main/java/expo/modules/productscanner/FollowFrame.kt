package expo.modules.productscanner

import androidx.camera.core.ImageProxy
import expo.modules.productscanner.rust.GuideInFrame
import expo.modules.productscanner.rust.Spotlight
import expo.modules.productscanner.rust.Strides
import java.nio.ByteBuffer

/** Call for every frame and before the frame is closed. Returns whether there is anything to draw. */
internal fun Spotlight.follow(frame: ImageProxy): Boolean {
  val brightness = frame.planes.first()
  return follow(brightness.bytes, brightness.rowStride.toUInt(), frame.guide)
}

/** A look at this frame, or at a part of its guide, begins. Call after [follow]. */
internal fun Spotlight.startLook(frame: ImageProxy) {
  val (brightness, blue, red) = frame.planes
  val strides = Strides(
    row = brightness.rowStride.toUInt(),
    colourRow = blue.rowStride.toUInt(),
    colourPixel = blue.pixelStride.toUInt(),
  )
  startLook(brightness.bytes, blue.bytes, red.bytes, strides, frame.guide)
}

private val ImageProxy.guide: GuideInFrame
  get() {
    val side = guideSide(width, height)
    return GuideInFrame(
      left = ((width - side) / 2 and 1.inv()).toUInt(),
      top = ((height - side) / 2 and 1.inv()).toUInt(),
      side = side.toUInt(),
      degrees = imageInfo.rotationDegrees.toUInt(),
    )
  }

/** All of them, wherever another reader left off. */
private val ImageProxy.PlaneProxy.bytes: ByteBuffer
  get() = buffer.duplicate().apply { clear() }
