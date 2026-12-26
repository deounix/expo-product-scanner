package expo.modules.productscanner

import expo.modules.productscanner.Processor.CPU
import expo.modules.productscanner.Processor.GPU_FULL
import expo.modules.productscanner.Processor.GPU_HALF
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ProcessorChoiceTest {
  @get:Rule
  val folder = TemporaryFolder()

  private lateinit var file: File

  @Before
  fun setUp() {
    file = File(folder.root, "choice")
  }

  private fun nextStart(crashed: Boolean = false) = ProcessorChoice(file) { crashed }

  @Test
  fun `tries both GPU modes on the first start`() {
    assertNull(nextStart().settled)
    assertEquals(listOf(GPU_HALF, GPU_FULL), nextStart().gpuModesToTry)
  }

  @Test
  fun `keeps the processor that won`() {
    nextStart().settle(GPU_HALF)
    assertEquals(GPU_HALF, nextStart().settled)
  }

  @Test
  fun `repeats a trial that was cut short once`() {
    nextStart().startTrial(GPU_HALF)
    assertNull(nextStart().settled)
    assertEquals(listOf(GPU_HALF, GPU_FULL), nextStart().gpuModesToTry)
  }

  @Test
  fun `skips only the mode whose trial was cut short twice`() {
    nextStart().startTrial(GPU_HALF)
    nextStart().startTrial(GPU_HALF)
    assertEquals(listOf(GPU_FULL), nextStart().gpuModesToTry)
    nextStart().startTrial(GPU_FULL)
    nextStart().startTrial(GPU_FULL)
    assertEquals(emptyList<Processor>(), nextStart().gpuModesToTry)
  }

  @Test
  fun `moves on when the winner keeps crashing the app`() {
    nextStart().settle(GPU_HALF)
    assertNull(nextStart(crashed = true).settled)
    assertEquals(listOf(GPU_FULL), nextStart(crashed = true).gpuModesToTry)
  }

  @Test
  fun `stays on the CPU even when the app crashes`() {
    nextStart().settle(CPU)
    assertEquals(CPU, nextStart(crashed = true).settled)
  }

  @Test
  fun `starts over when the note is damaged`() {
    file.writeText("GPU")
    assertNull(nextStart().settled)
    assertEquals(listOf(GPU_HALF, GPU_FULL), nextStart().gpuModesToTry)
  }
}
