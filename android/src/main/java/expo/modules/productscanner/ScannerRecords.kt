package expo.modules.productscanner

import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.types.Either
import expo.modules.kotlin.types.Enumerable
import expo.modules.kotlin.types.OptimizedRecord
import expo.modules.productscanner.rust.Candidate
import expo.modules.productscanner.rust.Framing
import expo.modules.productscanner.rust.Hint
import expo.modules.productscanner.rust.Seen
import expo.modules.productscanner.rust.Sighting

internal enum class ScannerTask(val value: String) : Enumerable {
  SCAN("scan"),
  BARCODE("barcode"),
  TEACH("teach"),
}

internal enum class SightingKind(val value: String) : Enumerable {
  BARCODE("barcode"),
  SURE("sure"),
  UNSURE("unsure"),
  GUESS("guess"),
  UNKNOWN("unknown"),
  EMPTY("empty"),
}

internal enum class HintKind(val value: String) : Enumerable {
  TOO_DARK("tooDark"),
  TOO_FAR("tooFar"),
}

@OptimizedRecord
internal class Choice(
  @Field val productId: String = "",
  @Field val score: Float = 0f,
) : Record

@OptimizedRecord
internal class SeenProduct(
  @Field val productId: String = "",
  @Field val score: Float = 0f,
  @Field val count: Int = 1,
) : Record

@OptimizedRecord
internal class SightingEvent(
  @Field val kind: SightingKind = SightingKind.UNKNOWN,
  @Field val code: String? = null,
  @Field val hint: HintKind? = null,
  @Field val choices: List<Choice> = emptyList(),
  @Field val products: List<SeenProduct> = emptyList(),
  @Field val doubtful: List<List<Choice>> = emptyList(),
) : Record

internal enum class FramingKind(val value: String) : Enumerable {
  EMPTY("empty"),
  ONE_THING("oneThing"),
  SEVERAL_THINGS("severalThings"),
}

@OptimizedRecord
internal class FramingEvent(@Field val framing: FramingKind = FramingKind.EMPTY) : Record

@OptimizedRecord
internal class CameraErrorEvent(@Field val message: String = "") : Record

@OptimizedRecord
internal class ProductPhoto(
  @Field val uri: String = "",
  @Field val cutOut: String? = null,
  @Field val embedding: ByteArray = ByteArray(0),
) : Record

/** A Record would lose the embeddings: Expo sends records through a map that cannot hold a Uint8Array. */
internal typealias TaughtProduct = Map<String, Either<String, List<ByteArray>>>

internal val TaughtProduct.id: String get() = getValue("id").first()
internal val TaughtProduct.embeddings: List<ByteArray> get() = getValue("embeddings").second()
internal val TaughtProduct.views: List<ByteArray> get() = getValue("views").second()

internal fun Sighting.toEvent(): SightingEvent = when (this) {
  is Sighting.Empty -> SightingEvent(SightingKind.EMPTY, hint = hint?.toKind())
  is Sighting.Unknown -> SightingEvent(SightingKind.UNKNOWN, hint = hint?.toKind())
  is Sighting.Unsure -> SightingEvent(SightingKind.UNSURE, choices = choices.map(Candidate::toChoice))
  is Sighting.Guess -> SightingEvent(SightingKind.GUESS, choices = choices.map(Candidate::toChoice))
  is Sighting.Sure -> SightingEvent(
    SightingKind.SURE,
    products = products.map(Seen::toProduct),
    doubtful = doubtful.map { it.map(Candidate::toChoice) },
  )
}

private fun Hint.toKind(): HintKind = when (this) {
  Hint.TOO_DARK -> HintKind.TOO_DARK
  Hint.TOO_FAR -> HintKind.TOO_FAR
}

internal fun Framing.toEvent() = FramingEvent(
  when (this) {
    Framing.EMPTY -> FramingKind.EMPTY
    Framing.ONE_THING -> FramingKind.ONE_THING
    Framing.SEVERAL_THINGS -> FramingKind.SEVERAL_THINGS
  },
)

internal fun Candidate.toChoice() = Choice(productId, score)

private fun Seen.toProduct() = SeenProduct(productId, score, count.toInt())
