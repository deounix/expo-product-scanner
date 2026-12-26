package expo.modules.productscanner

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import java.io.File

private const val MOST_ATTEMPTS = 2
private const val CRASHES_TO_GIVE_UP = 2

/** Fastest first. */
internal enum class Processor { GPU_HALF, GPU_FULL, CPU }

/**
 * Remembers on disk which processor runs the model, and which one was on trial when the app stopped.
 *
 * A bad GPU driver can kill the process, so a trial is written down before it starts. A user who closes
 * the app looks the same from here, so a mode is only given up after its second unfinished trial.
 */
internal class ProcessorChoice(private val file: File, private val crashedSince: (Long) -> Boolean) {
  private class Note(val processor: Processor, val attempts: Int)

  private var note = read()

  /** The processor that won, unless it has crashed the app since. */
  val settled: Processor?
    get() = note?.takeIf { it.attempts == 0 && !isGivenUp(it) }?.processor

  val gpuModesToTry: List<Processor>
    get() {
      val gpuModes = Processor.entries - Processor.CPU
      val last = note ?: return gpuModes
      return gpuModes.filter { it > last.processor || (it == last.processor && !isGivenUp(last)) }
    }

  fun startTrial(processor: Processor) {
    val earlier = note?.takeIf { it.processor == processor }?.attempts ?: 0
    write(Note(processor, earlier + 1))
  }

  fun settle(processor: Processor) = write(Note(processor, attempts = 0))

  private fun isGivenUp(note: Note): Boolean =
    if (note.attempts == 0) {
      note.processor != Processor.CPU && crashedSince(file.lastModified())
    } else {
      note.attempts >= MOST_ATTEMPTS
    }

  private fun write(note: Note) {
    this.note = note
    file.writeText("${note.processor} ${note.attempts}")
  }

  private fun read(): Note? {
    if (!file.exists()) return null
    val words = file.readText().split(' ')
    val processor = Processor.entries.find { it.name == words.first() } ?: return null
    return Note(processor, words.last().toIntOrNull() ?: return null)
  }

  companion object {
    /** Android empties this directory when the app or the system is updated, which calls for a new trial. */
    fun of(context: Context) =
      ProcessorChoice(File(context.codeCacheDir, "encoder-$MODEL_VERSION")) { crashedSince(context, it) }
  }
}

/** Whether native code ended the app the last times it ran. Before Android 11 there is no way to tell. */
private fun crashedSince(context: Context, time: Long): Boolean {
  if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return false
  val exits = context.getSystemService(ActivityManager::class.java)
    .getHistoricalProcessExitReasons(null, 0, CRASHES_TO_GIVE_UP)
  return exits.size == CRASHES_TO_GIVE_UP &&
    exits.all { it.reason == ApplicationExitInfo.REASON_CRASH_NATIVE && it.timestamp > time }
}
