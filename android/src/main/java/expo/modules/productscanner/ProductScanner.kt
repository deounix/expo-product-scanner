package expo.modules.productscanner

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Rect
import android.graphics.RectF
import android.os.SystemClock
import android.util.Log
import android.util.Size
import androidx.camera.core.ImageProxy
import androidx.core.net.toUri
import com.google.ai.edge.litert.LiteRtException
import expo.modules.kotlin.exception.CodedException
import expo.modules.productscanner.rust.BarcodeWatch
import expo.modules.productscanner.rust.CodeInFrame
import expo.modules.productscanner.rust.Lesson
import expo.modules.productscanner.rust.MatcherException
import expo.modules.productscanner.rust.ProductMatcher
import expo.modules.productscanner.rust.Reading
import expo.modules.productscanner.rust.Spotlight
import expo.modules.productscanner.rust.Square
import expo.modules.productscanner.rust.otherViews
import java.io.File
import java.nio.ByteBuffer
import java.util.UUID
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.min
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import zxingcpp.BarcodeReader

internal const val TAG = "ProductScanner"

/** Changes whenever photos should be described again. */
internal const val MODEL_VERSION = "pe-core-t16-384-4"

/** Embeddings from these versions can still be compared with new ones. */
internal val COMPARABLE_VERSIONS = listOf("pe-core-t16-384-3", "pe-core-t16-384-2")

private const val PHOTO_SIDE = 512
private const val JPEG_QUALITY = 90

/** Called from any thread. */
internal interface ScanListener {
  /** Only when the user should see a change. */
  fun onSighting(sighting: SightingEvent)
  fun onFraming(framing: FramingEvent)

  /** The lights changed. Tells where the guide lies on screen. */
  fun onLight(guide: RectF)
}

/** The one encoder and matcher of the app. Frames arrive on [worker], one at a time. */
internal class ProductScanner(private val context: Context) : AutoCloseable {
  val worker: ExecutorService = Executors.newSingleThreadExecutor { Thread(it, TAG) }

  /** Barcodes should not wait for the encoder, neither while it loads nor while it runs. */
  private val encoderThread =
    Executors.newSingleThreadExecutor { Thread(it, "$TAG.encoder") }.asCoroutineDispatcher()

  @Volatile
  private var matcher = newMatcher()

  @Volatile
  private var encoder: ProductEncoder? = null
  private val encoderCrop = FrameCrop(ENCODER_SIDE)
  private val photoCrop by lazy(LazyThreadSafetyMode.NONE) { FrameCrop(PHOTO_SIDE) }
  private val pace = ScanPace(context)
  private val barcodeWatch = BarcodeWatch()

  /** The lights on the camera preview that is running. */
  @Volatile
  var spotlight: Spotlight? = null

  /** While true, the pixels in [encoderCrop] and [nextSquare] are in use on the encoder thread. */
  private val comparing = AtomicBoolean()
  private var nextSquare = WHOLE_SQUARE

  /** Goes up on every reset, so a look that started before it can be thrown away. */
  private val round = AtomicInteger()
  private val barcodeReader = BarcodeReader(
    BarcodeReader.Options(
      formats = setOf(BarcodeReader.Format.EAN_13, BarcodeReader.Format.EAN_8, BarcodeReader.Format.UPC_A),
      tryHarder = true,
      tryRotate = true,
    ),
  )

  suspend fun prepare() {
    withContext(encoderThread) { loadedEncoder() }
  }

  suspend fun describePhoto(uri: String): ProductPhoto = withContext(encoderThread) {
    val photo = openSavedPhoto(uri)
    describe(photo, uri, lessonFrom(loadedEncoder().look(photo.toRgba(ENCODER_SIDE).toPlanarRgb())))
  }

  /** Pauses between views, so that the camera can keep looking and a warm phone can cool down. */
  suspend fun describeViews(uri: String): ByteArray {
    val photo = withContext(Dispatchers.Default) { openSavedPhoto(uri).toRgba(ENCODER_SIDE) }
    if (withContext(encoderThread) { isEmpty(photo) }) throw NothingInSquareException()
    val views = withContext(Dispatchers.Default) { otherViews(photo) }
    return views.map { view ->
      delay(pace.restMillis)
      describeView(view)
    }.reduce(ByteArray::plus)
  }

  /** Returns the ids of those it could not read. It knows all the others. */
  fun loadProducts(products: List<TaughtProduct>): List<String> {
    val fresh = newMatcher()
    val unreadable = products.filterNot { fresh.learned(it) }
    // The old matcher may be in use on the worker; it is freed once nothing refers to it.
    matcher = fresh
    return unreadable.map { it.id }
  }

  fun putProduct(product: TaughtProduct) = matcher.put(product.id, product.embeddings, product.views)

  fun removeProduct(productId: String) {
    matcher.remove(productId)
  }

  fun closestTo(embeddings: List<ByteArray>, exceptId: String?): Choice? =
    matcher.closestTo(embeddings, exceptId)?.toChoice()

  fun scanNext() = worker.execute {
    startOver()
    barcodeWatch.scanNext()
  }

  /** For another task or another camera. Lets the lights fade and then calls [onDark]. */
  fun startAfresh(spotlight: Spotlight, onDark: () -> Unit) {
    scanNext()
    goDark(spotlight, onDark)
  }

  /** Waits in line, as the frame being read right now may still light something. */
  fun goDark(spotlight: Spotlight, onDark: () -> Unit) {
    try {
      worker.execute {
        spotlight.goOut()
        onDark()
      }
    } catch (_: RejectedExecutionException) {
      // The app is closing, and the scanner was closed before its view.
    }
  }

  fun skipBarcode(code: String) = worker.execute { barcodeWatch.skip(code) }

  fun scan(frame: ImageProxy, preview: Size, task: ScannerTask, spotlight: Spotlight, listener: ScanListener) {
    val now = SystemClock.elapsedRealtime()
    val guide = guideOnScreen(frame.uprightSize, preview)
    val canFollow = task != ScannerTask.BARCODE && pace.canFollow(now)
    val isLit = if (canFollow) spotlight.follow(frame) else spotlight.goOut()
    if (isLit) listener.onLight(guide)
    if (task != ScannerTask.TEACH) {
      val reading = if (task == ScannerTask.SCAN) Reading.SCAN else Reading.LESSON
      val code = barcodeWatch.read(codesIn(frame), now / 1_000.0, reading)
      if (code != null) {
        // The barcode card replaces whatever was shown for the product's looks.
        startOver()
        if (spotlight.goOut()) listener.onLight(guide)
        listener.onSighting(SightingEvent(SightingKind.BARCODE, code))
        return
      }
      if (task == ScannerTask.BARCODE || barcodeWatch.isCodeInView()) return
    }
    val encoder = encoder ?: return
    if (comparing.get() || !pace.isDue(now)) return
    val square = if (task == ScannerTask.TEACH) WHOLE_SQUARE else nextSquare
    val pixels = encoderCrop.read(frame, square)
    if (canFollow) spotlight.startLook(frame)
    val started = round.get()
    onEncoderThread {
      val sight = encoder.look(pixels)
      if (round.get() != started) return@onEncoderThread
      if (task == ScannerTask.TEACH) {
        aim(sight, spotlight, listener)
      } else {
        recognise(sight, pixels.brightness(), square, spotlight, listener)
      }
      listener.onLight(guide)
    }
  }

  fun photograph(frame: ImageProxy): ProductPhoto {
    val encoder = checkNotNull(encoder) { "prepare() has not finished" }
    val photo = photoCrop.read(frame).toBitmap(PHOTO_SIDE)
    // Cropped on the encoder thread too, where no look can still be using the pixels.
    return runBlocking(encoderThread) {
      val lesson = lessonFrom(encoder.look(encoderCrop.read(frame)))
      if (lesson.isEmpty) throw NothingInSquareException()
      describe(photo, saveJpeg(photo), lesson)
    }
  }

  override fun close() {
    // Last in line on both threads, so no frame is left that needs the encoder.
    worker.execute {
      encoderThread.executor.execute { encoder?.close() }
      encoderThread.close()
    }
    worker.shutdown()
  }

  /** Call on [encoderThread]. */
  private fun loadedEncoder(): ProductEncoder = encoder ?: ProductEncoder(context).also { encoder = it }

  private fun startOver() {
    round.incrementAndGet()
    matcher.reset()
  }

  private fun onEncoderThread(look: () -> Unit) {
    comparing.set(true)
    encoderThread.executor.execute {
      try {
        look()
      } catch (failure: LiteRtException) {
        Log.e(TAG, "Frame skipped", failure)
      } catch (failure: MatcherException) {
        Log.e(TAG, "Frame skipped", failure)
      } finally {
        comparing.set(false)
      }
    }
  }

  private suspend fun describeView(rgba: ByteArray): ByteArray = withContext(encoderThread) {
    val sight = loadedEncoder().look(ByteBuffer.wrap(rgba).toPlanarRgb())
    matcher.view(sight.embeddings, sight.masks)
  }

  private fun recognise(
    sight: Sight,
    brightness: ByteBuffer,
    square: Square,
    spotlight: Spotlight,
    listener: ScanListener,
  ) {
    val look = matcher.observe(sight.embeddings, sight.masks, brightness, square, spotlight)
    nextSquare = look.next
    look.news?.let { listener.onSighting(it.toEvent()) }
  }

  private fun aim(sight: Sight, spotlight: Spotlight, listener: ScanListener) {
    matcher.aim(sight.embeddings, sight.masks, spotlight)?.let { listener.onFraming(it.toEvent()) }
  }

  private fun isEmpty(photo: ByteBuffer): Boolean =
    lessonFrom(loadedEncoder().look(photo.toPlanarRgb())).isEmpty

  private fun lessonFrom(sight: Sight): Lesson = matcher.lesson(sight.embeddings, sight.masks)

  private fun describe(photo: Bitmap, uri: String, lesson: Lesson) =
    ProductPhoto(uri, lesson.cutOut?.let { saveJpeg(cutOut(photo, it)) }, lesson.embedding)

  /** A code whose middle is in the guide may reach out of it, so a larger square is read. */
  private fun codesIn(frame: ImageProxy): List<CodeInFrame> {
    val side = min(frame.width, frame.height)
    val left = (frame.width - side) / 2
    val top = (frame.height - side) / 2
    frame.setCropRect(Rect(left, top, left + side, top + side))
    return barcodeReader.read(frame).mapNotNull { result ->
      val (start, end) = result.position.run { topLeft to bottomRight }
      result.text?.let {
        CodeInFrame(
          text = it,
          x = shareOfGuide((start.x + end.x) / 2f, side),
          y = shareOfGuide((start.y + end.y) / 2f, side),
        )
      }
    }
  }

  private fun saveJpeg(picture: Bitmap): String {
    val file = File(context.cacheDir, "product-${UUID.randomUUID()}.jpg")
    file.outputStream().use { picture.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, it) }
    return file.toUri().toString()
  }
}

private fun ProductMatcher.learned(product: TaughtProduct): Boolean = try {
  put(product.id, product.embeddings, product.views)
  true
} catch (failure: MatcherException) {
  Log.e(TAG, "Product left out", failure)
  false
}

private fun newMatcher() = ProductMatcher(EMBEDDING_SIZE.toUInt())

private val ImageProxy.uprightSize: Size
  get() = if (imageInfo.rotationDegrees % 180 == 0) Size(width, height) else Size(height, width)

/** Release builds rename classes, so the code cannot come from the name of this one. */
internal class NothingInSquareException :
  CodedException("ERR_NOTHING_IN_SQUARE", "There is nothing in the square", null)
