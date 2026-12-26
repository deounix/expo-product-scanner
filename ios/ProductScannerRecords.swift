import ExpoModulesCore

enum ScannerTask: String, Enumerable {
  case scan, barcode, teach
}

struct TaughtProduct: Record {
  @Field(.required) var id = ""
  @Field(.required) var embeddings: [Data] = []
  @Field(.required) var views: [Data] = []
}

struct ProductPhoto: Record {
  @Field var uri = ""
  @Field var cutOut: String?
  @Field var embedding = Data()

  init() {}

  init(_ photo: CapturedPhoto) {
    uri = photo.url.absoluteString
    cutOut = photo.cutOut?.absoluteString
    embedding = photo.embedding
  }
}

enum SightingKind: String, Enumerable {
  case barcode, sure, unsure, guess, unknown, empty
}

enum HintKind: String, Enumerable {
  case tooDark, tooFar

  init(_ hint: Hint) {
    self =
      switch hint {
      case .tooDark: .tooDark
      case .tooFar: .tooFar
      }
  }
}

struct CandidateRecord: Record {
  @Field var productId = ""
  @Field var score: Float = 0

  init() {}

  init(_ candidate: Candidate) {
    productId = candidate.productId
    score = candidate.score
  }
}

struct SeenRecord: Record {
  @Field var productId = ""
  @Field var score: Float = 0
  @Field var count = 1

  init() {}

  init(_ seen: Seen) {
    productId = seen.productId
    score = seen.score
    count = Int(seen.count)
  }
}

struct SightingEvent: Record {
  @Field var kind = SightingKind.unknown
  @Field var code: String?
  @Field var hint: HintKind?
  @Field var choices: [CandidateRecord] = []
  @Field var products: [SeenRecord] = []
  @Field var doubtful: [[CandidateRecord]] = []

  init() {}

  init(barcode: String) {
    kind = .barcode
    code = barcode
  }

  init(_ sighting: Sighting) {
    switch sighting {
    case .sure(let products, let doubtful):
      kind = .sure
      self.products = products.map(SeenRecord.init)
      self.doubtful = doubtful.map { $0.map(CandidateRecord.init) }
    case .unsure(let candidates):
      kind = .unsure
      choices = candidates.map(CandidateRecord.init)
    case .guess(let candidates):
      kind = .guess
      choices = candidates.map(CandidateRecord.init)
    case .unknown(let hint):
      kind = .unknown
      self.hint = hint.map(HintKind.init)
    case .empty(let hint):
      kind = .empty
      self.hint = hint.map(HintKind.init)
    }
  }
}

enum FramingKind: String, Enumerable {
  case empty, oneThing, severalThings
}

struct FramingEvent: Record {
  @Field var framing = FramingKind.empty

  init() {}

  init(_ framing: Framing) {
    self.framing =
      switch framing {
      case .empty: .empty
      case .oneThing: .oneThing
      case .severalThings: .severalThings
      }
  }
}

final class NothingInSquareException: Exception, @unchecked Sendable {
  override var reason: String { "There is nothing in the square" }
}
