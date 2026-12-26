package expo.modules.productscanner

import android.content.Context
import android.os.SystemClock
import android.util.Log
import com.google.ai.edge.litert.Accelerator
import com.google.ai.edge.litert.CompiledModel
import com.google.ai.edge.litert.CompiledModel.GpuOptions
import com.google.ai.edge.litert.LiteRtException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import kotlin.math.abs
import kotlin.math.sin
import kotlin.math.sqrt

internal const val ENCODER_SIDE = 384
internal const val EMBEDDING_SIZE = 192

private const val SPOTS = 9
private const val MASK_PIXELS = 96 * 96

private const val MODEL_ASSET = "product_encoder.tflite"
private const val SAME_EMBEDDING = 0.998f
private const val SAME_PIXELS = 0.99f

/** The matcher leaves out a spot whose mask covers less, so its embedding may be anything. */
private const val LEAST_COVER = 0.02f
private const val LENGTH_TOLERANCE = 0.02f
private const val TIMED_RUNS = 3
private const val CPU_THREADS = 4

/** What the model says about one square: the whole of it and then each spot, and a mask for each spot. */
internal class Sight {
  val embeddings: ByteBuffer = directFloats((1 + SPOTS) * EMBEDDING_SIZE)
  val masks: ByteBuffer = directFloats(SPOTS * MASK_PIXELS)
}

/** Not thread-safe: the GPU context and the output buffers belong to the thread that made them. */
internal class ProductEncoder(private val context: Context) : AutoCloseable {
  private val sight = Sight()
  private var engine = fastestEngine()

  init {
    look(samplePixels())
  }

  /** Takes planar RGB in -1..1. The result is overwritten by the next call. */
  fun look(rgb: FloatArray): Sight {
    if (engine.processor == Processor.CPU) {
      engine.run(rgb, sight)
    } else if (!runsOnGpu(rgb)) {
      val cpu = Engine.open(context, Processor.CPU)
      engine.close()
      engine = cpu
      engine.run(rgb, sight)
    }
    return sight
  }

  override fun close() = engine.close()

  private fun runsOnGpu(rgb: FloatArray): Boolean = try {
    engine.run(rgb, sight)
    sight.isSound().also { if (!it) Log.w(TAG, "GPU result is broken, continuing on the CPU") }
  } catch (failure: LiteRtException) {
    Log.w(TAG, "GPU stopped working, continuing on the CPU", failure)
    false
  }

  private fun fastestEngine(): Engine {
    val choice = ProcessorChoice.of(context)
    val settled = choice.settled ?: return tryAll(choice)
    return openOrNull(settled) ?: Engine.open(context, Processor.CPU)
  }

  private fun tryAll(choice: ProcessorChoice): Engine {
    val cpu = Engine.open(context, Processor.CPU)
    val sample = samplePixels()
    val cpuTrial = cpu.trial(sample)
    for (processor in choice.gpuModesToTry) {
      choice.startTrial(processor)
      val gpu = openOrNull(processor) ?: continue
      if (gpu.isCorrectAndFaster(cpuTrial, sample)) {
        choice.settle(processor)
        cpu.close()
        return gpu
      }
      gpu.close()
    }
    choice.settle(Processor.CPU)
    return cpu
  }

  private fun openOrNull(processor: Processor): Engine? = try {
    Engine.open(context, processor)
  } catch (failure: LiteRtException) {
    Log.i(TAG, "$processor not available: ${failure.message}")
    null
  }
}

private class Trial(val sight: Sight, val millis: Long)

private class Engine(private val model: CompiledModel, val processor: Processor) : AutoCloseable {
  private val inputs = model.createInputBuffers()
  private val outputs = model.createOutputBuffers()

  fun run(rgb: FloatArray, sight: Sight) {
    inputs.first().writeFloat(rgb)
    model.run(inputs, outputs)
    listOf(sight.embeddings, sight.masks).forEachIndexed { at, result ->
      result.clear()
      outputs[at].read(result)
      result.clear()
    }
  }

  fun trial(rgb: FloatArray): Trial {
    val sight = Sight()
    run(rgb, sight)
    val millis = (1..TIMED_RUNS).minOf {
      val start = SystemClock.elapsedRealtime()
      run(rgb, sight)
      SystemClock.elapsedRealtime() - start
    }
    return Trial(sight, millis)
  }

  fun isCorrectAndFaster(cpu: Trial, sample: FloatArray): Boolean = try {
    val own = trial(sample)
    val embeddings = own.sight.likenessTo(cpu.sight)
    val pixels = own.sight.samePixelsAs(cpu.sight)
    Log.i(TAG, "CPU ${cpu.millis} ms, $processor ${own.millis} ms, embeddings $embeddings, mask pixels $pixels")
    // Comparing with NaN is false, so a broken result fails here too.
    embeddings > SAME_EMBEDDING && pixels > SAME_PIXELS && own.millis < cpu.millis
  } catch (failure: LiteRtException) {
    Log.w(TAG, "$processor trial failed", failure)
    false
  }

  override fun close() {
    inputs.forEach { it.close() }
    outputs.forEach { it.close() }
    model.close()
  }

  companion object {
    fun open(context: Context, processor: Processor): Engine =
      Engine(CompiledModel.create(context.assets, MODEL_ASSET, optionsFor(context, processor)), processor)

    private fun optionsFor(context: Context, processor: Processor): CompiledModel.Options {
      if (processor == Processor.CPU) {
        return CompiledModel.Options(Accelerator.CPU).apply {
          cpuOptions = CompiledModel.CpuOptions(numThreads = CPU_THREADS)
        }
      }
      return CompiledModel.Options(Accelerator.GPU).disableAutoFallbackToCpu().apply {
        gpuOptions = GpuOptions(
          precision = if (processor == Processor.GPU_HALF) GpuOptions.Precision.FP16 else GpuOptions.Precision.FP32,
          serializationDir = context.codeCacheDir.path,
          modelCacheKey = "$MODEL_VERSION-$processor",
          serializeProgramCache = true,
        )
      }
    }
  }
}

/**
 * A patterned box on a plain counter. The trial needs something like a product: on a pattern that fills the
 * square, half precision strays much further from the CPU than it does on any photo.
 */
private fun samplePixels() = FloatArray(3 * ENCODER_SIDE * ENCODER_SIDE) {
  val across = it % ENCODER_SIDE
  val down = it / ENCODER_SIDE % ENCODER_SIDE
  if (across in 77..307 && down in 42..342) sin(across * 0.1f) * sin(down * 0.07f) else 0.2f
}

/** The lowest cosine between the embeddings that [reference] would have the matcher use. */
private fun Sight.likenessTo(reference: Sight): Float {
  val own = embeddings.asFloatBuffer()
  val right = reference.embeddings.asFloatBuffer()
  val masks = reference.masks.asFloatBuffer()
  val used = listOf(0) + (1..SPOTS).filter { spot ->
    (0 until MASK_PIXELS).sumOf { masks[(spot - 1) * MASK_PIXELS + it].toDouble() } >= LEAST_COVER * MASK_PIXELS
  }
  return used.minOf { cosine(own, right, it * EMBEDDING_SIZE) }
}

/** The share of mask pixels that are on the thing in both, or beside it in both. */
private fun Sight.samePixelsAs(reference: Sight): Float {
  val own = masks.asFloatBuffer()
  val right = reference.masks.asFloatBuffer()
  val pixels = SPOTS * MASK_PIXELS
  return (0 until pixels).count { own[it] > 0.5f == right[it] > 0.5f }.toFloat() / pixels
}

private fun cosine(a: FloatBuffer, b: FloatBuffer, start: Int): Float {
  var dot = 0f
  var leftSquares = 0f
  var rightSquares = 0f
  for (i in start until start + EMBEDDING_SIZE) {
    dot += a[i] * b[i]
    leftSquares += a[i] * a[i]
    rightSquares += b[i] * b[i]
  }
  return dot / sqrt(leftSquares * rightSquares)
}

private fun directFloats(count: Int): ByteBuffer =
  ByteBuffer.allocateDirect(count * Float.SIZE_BYTES).order(ByteOrder.LITTLE_ENDIAN)

/** Every embedding has length 1. A broken mask breaks the embedding that was made with it. */
private fun Sight.isSound(): Boolean {
  val values = embeddings.asFloatBuffer()
  return (0..SPOTS).all { row ->
    var squares = 0f
    for (i in 0 until EMBEDDING_SIZE) squares += values[row * EMBEDDING_SIZE + i].let { it * it }
    abs(squares - 1f) < LENGTH_TOLERANCE
  }
}
