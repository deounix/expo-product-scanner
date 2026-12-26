mod spotlight;

use std::fmt;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use matcher_core as core;
use spotlight::Spotlight;

uniffi::setup_scaffolding!();

/// Tuned for the current image model, so a new model needs new values. The scores and `clear_lead`
/// come from product photos taught on one counter and scanned on another, alone and next to other
/// things. `min_guess` is high enough that blank counters and hands rarely get a list.
/// `same_object` allows for a shaking hand. `same_product` keeps most untaught flavours beside a
/// pack from being counted as one more of it. `stay_score` and the numbers of looks are judgement
/// calls.
const POLICY: core::Policy = core::Policy {
    min_score: 0.73,
    min_score_alone: 0.77,
    clear_lead: 0.12,
    stay_score: 0.55,
    steady_looks: 2,
    window: 5,
    same_object: 0.70,
    same_pack: 0.80,
    same_product: core::SameProduct {
        alike: 0.85,
        score: 0.80,
    },
    min_guess: 0.60,
    stay_guess: 0.56,
    guess_looks: 4,
    choices: 3,
    settle_looks: 2,
    rest_looks: 2,
    stranger_looks: 6,
    doubt_looks: 4,
    stale_looks: 5,
};

#[derive(Debug, uniffi::Error)]
pub enum MatcherError {
    BadEmbedding { reason: String },
    NotSquare,
}

impl fmt::Display for MatcherError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::BadEmbedding { reason } => f.write_str(reason),
            Self::NotSquare => f.write_str("the photo is not square"),
        }
    }
}

impl std::error::Error for MatcherError {}

impl From<core::EmbeddingError> for MatcherError {
    fn from(error: core::EmbeddingError) -> Self {
        Self::BadEmbedding {
            reason: error.to_string(),
        }
    }
}

#[derive(uniffi::Record)]
pub struct Candidate {
    pub product_id: String,
    pub score: f32,
}

impl From<core::Candidate> for Candidate {
    fn from(c: core::Candidate) -> Self {
        Self {
            product_id: c.product_id,
            score: c.score,
        }
    }
}

/// A product that is certain.
#[derive(uniffi::Record)]
pub struct Seen {
    pub product_id: String,
    pub score: f32,
    /// How many of it are in view. Too few when some are hidden or not clear.
    pub count: u32,
}

impl From<core::Seen> for Seen {
    fn from(core::Seen { product, count }: core::Seen) -> Self {
        Self {
            product_id: product.product_id,
            score: product.score,
            count: u32::try_from(count).unwrap_or(u32::MAX),
        }
    }
}

/// What the user could change for the camera to see more.
#[derive(uniffi::Enum)]
pub enum Hint {
    TooDark,
    TooFar,
}

impl From<core::Hint> for Hint {
    fn from(hint: core::Hint) -> Self {
        match hint {
            core::Hint::TooDark => Self::TooDark,
            core::Hint::TooFar => Self::TooFar,
        }
    }
}

#[derive(uniffi::Enum)]
pub enum Sighting {
    /// Nothing lies there, or only what already lay beside the last product.
    Empty { hint: Option<Hint> },
    /// Something lies there, and it is no product we know.
    Unknown { hint: Option<Hint> },
    /// One thing that could be any of these.
    Unsure { choices: Vec<Candidate> },
    /// One thing that looks a little like these.
    Guess { choices: Vec<Candidate> },
    Sure {
        /// Every product in view.
        products: Vec<Seen>,
        /// Other things beside them, each with the products it could be.
        doubtful: Vec<Vec<Candidate>>,
    },
}

impl From<core::Sighting> for Sighting {
    fn from(sighting: core::Sighting) -> Self {
        let candidates = |found: Vec<core::Candidate>| found.into_iter().map(Candidate::from);
        match sighting {
            core::Sighting::Empty(hint) => Self::Empty {
                hint: hint.map(Hint::from),
            },
            core::Sighting::Unknown(hint) => Self::Unknown {
                hint: hint.map(Hint::from),
            },
            core::Sighting::Unsure(choices) => Self::Unsure {
                choices: candidates(choices).collect(),
            },
            core::Sighting::Guess(choices) => Self::Guess {
                choices: candidates(choices).collect(),
            },
            core::Sighting::Sure { products, doubtful } => Self::Sure {
                products: products.into_iter().map(Seen::from).collect(),
                doubtful: doubtful
                    .into_iter()
                    .map(|choices| candidates(choices).collect())
                    .collect(),
            },
        }
    }
}

/// A part of the guide square, in shares of its side and as it is held upright.
#[derive(uniffi::Record)]
pub struct Square {
    pub x: f32,
    pub y: f32,
    pub side: f32,
}

impl From<core::Square> for Square {
    fn from(core::Square { x, y, side }: core::Square) -> Self {
        Self { x, y, side }
    }
}

impl From<Square> for core::Square {
    fn from(Square { x, y, side }: Square) -> Self {
        Self { x, y, side }
    }
}

#[derive(uniffi::Record)]
pub struct Look {
    /// Only when the user should see something new.
    pub news: Option<Sighting>,
    /// The part of the square to look at next.
    pub next: Square,
}

/// What would be on a teaching photo.
#[derive(uniffi::Enum)]
pub enum Framing {
    Empty,
    OneThing,
    SeveralThings,
}

/// What a product is taught with.
#[derive(uniffi::Record)]
pub struct Lesson {
    /// Little-endian `f32`s.
    pub embedding: Vec<u8>,
    /// Pairs of x and y to cut the product out along. `None` when the cut-out would look bad.
    pub cut_out: Option<Vec<f32>>,
    /// There is nothing in the square to learn.
    pub is_empty: bool,
}

#[derive(uniffi::Object)]
pub struct ProductMatcher {
    dimension: usize,
    scanner: Mutex<core::Scanner>,
    viewfinder: Mutex<core::Viewfinder>,
}

#[uniffi::export]
impl ProductMatcher {
    #[uniffi::constructor]
    #[must_use]
    pub fn new(dimension: u32) -> Arc<Self> {
        let dimension = dimension as usize;
        Arc::new(Self {
            dimension,
            scanner: Mutex::new(core::Scanner::new(core::Catalogue::new(dimension), POLICY)),
            viewfinder: Mutex::default(),
        })
    }

    /// Adds a product or replaces its photos. Embeddings are little-endian `f32`s. `views` has one
    /// item for each photo: what [`Self::view`] returned for its other views, one after the other.
    pub fn put(
        &self,
        product_id: String,
        photos: &[Vec<u8>],
        views: &[Vec<u8>],
    ) -> Result<(), MatcherError> {
        let photos = photos
            .iter()
            .map(|bytes| core::Embedding::from_le_bytes(bytes, self.dimension))
            .collect::<Result<Vec<_>, _>>()?;
        let views = views
            .iter()
            .flat_map(|views| views.chunks(self.dimension.max(1)))
            .map(core::Embedding::from_small_bytes)
            .collect::<Result<Vec<_>, _>>()?;
        let mut scanner = locked(&self.scanner);
        Ok(scanner.catalogue.put(product_id, &photos, &views)?)
    }

    pub fn remove(&self, product_id: &str) -> bool {
        locked(&self.scanner).catalogue.remove(product_id)
    }

    /// The product that these photos look most like, if one looks like it a lot. `except_id` is the
    /// product they are taken for.
    // UniFFI has no borrowed form of an optional string.
    #[allow(clippy::needless_pass_by_value)]
    pub fn closest_to(
        &self,
        photos: &[Vec<u8>],
        except_id: Option<String>,
    ) -> Result<Option<Candidate>, MatcherError> {
        let photos = photos
            .iter()
            .map(|bytes| core::Embedding::from_le_bytes(bytes, self.dimension))
            .collect::<Result<Vec<_>, _>>()?;
        let closest = locked(&self.scanner)
            .catalogue
            .looks_like(&photos, except_id.as_deref())?;
        Ok(closest.map(Candidate::from))
    }

    /// Takes the model's two outputs for `square`, the part that the last look asked for, and the
    /// brightness of some of its pixels. Lights up what it recognises.
    pub fn observe(
        &self,
        embeddings: &[u8],
        masks: &[u8],
        brightness: &[u8],
        square: Square,
        spotlight: &Spotlight,
    ) -> Result<Look, MatcherError> {
        let sight = self.sight(embeddings, masks)?;
        let is_dark = core::is_dark(brightness);
        let look = locked(&self.scanner).observe(&sight, square.into(), is_dark);
        match look.scene {
            Some(scene) => spotlight.light(&scene),
            None => spotlight.light_one(look.found.as_ref()),
        }
        Ok(Look {
            news: look.news.map(Sighting::from),
            next: look.next.into(),
        })
    }

    /// The same for the whole square while a product is being lined up for its photo. Returns what
    /// has changed.
    pub fn aim(
        &self,
        embeddings: &[u8],
        masks: &[u8],
        spotlight: &Spotlight,
    ) -> Result<Option<Framing>, MatcherError> {
        let sight = self.sight(embeddings, masks)?;
        let aim = locked(&self.viewfinder).observe(&sight);
        spotlight.light(&aim.scene);
        Ok(aim.news.map(|framing| match framing {
            core::Framing::Empty => Framing::Empty,
            core::Framing::OneThing => Framing::OneThing,
            core::Framing::SeveralThings => Framing::SeveralThings,
        }))
    }

    /// The same for a teaching photo.
    pub fn lesson(&self, embeddings: &[u8], masks: &[u8]) -> Result<Lesson, MatcherError> {
        let lesson = self.sight(embeddings, masks)?.lesson();
        Ok(Lesson {
            embedding: lesson.embedding.to_le_bytes(),
            cut_out: lesson.cut_out.map(Vec::into_flattened),
            is_empty: lesson.is_empty,
        })
    }

    /// The same for one of the [`other_views`] of a teaching photo. One byte for each value.
    pub fn view(&self, embeddings: &[u8], masks: &[u8]) -> Result<Vec<u8>, MatcherError> {
        let lesson = self.sight(embeddings, masks)?.lesson();
        Ok(lesson.embedding.to_small_bytes())
    }

    pub fn reset(&self) {
        locked(&self.scanner).reset();
        locked(&self.viewfinder).reset();
    }
}

impl ProductMatcher {
    fn sight(&self, embeddings: &[u8], masks: &[u8]) -> Result<core::Sight, MatcherError> {
        Ok(core::Sight::from_le_bytes(
            embeddings,
            masks,
            self.dimension,
        )?)
    }
}

/// A teaching photo as it would look with the product turned, leaned or in dim light. Takes four
/// bytes for each pixel, in any order, and returns them in the same one.
#[uniffi::export]
pub fn other_views(photo: &[u8]) -> Result<Vec<Vec<u8>>, MatcherError> {
    core::views(photo).ok_or(MatcherError::NotSquare)
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// A barcode as it was read, with its middle in shares of the guide square.
#[derive(uniffi::Record)]
pub struct CodeInFrame {
    pub text: String,
    pub x: f32,
    pub y: f32,
}

#[derive(Clone, Copy, uniffi::Enum)]
pub enum Reading {
    /// Quick, and quiet about skipped codes.
    Scan,
    /// For the barcode of a product. Two frames have to agree.
    Lesson,
}

impl From<Reading> for core::Reading {
    fn from(reading: Reading) -> Self {
        match reading {
            Reading::Scan => Self::Scan,
            Reading::Lesson => Self::Lesson,
        }
    }
}

/// Picks the barcode the user points at, and reports it once.
#[derive(Default, uniffi::Object)]
pub struct BarcodeWatch(Mutex<core::BarcodeWatch>);

#[uniffi::export]
impl BarcodeWatch {
    #[uniffi::constructor]
    #[must_use]
    pub fn new() -> Arc<Self> {
        Arc::default()
    }

    /// Takes every code in a frame, misread ones too, and when that was in seconds. Returns the one
    /// to report, in EAN form.
    pub fn read(&self, codes: Vec<CodeInFrame>, now: f64, reading: Reading) -> Option<String> {
        let codes = codes.into_iter().filter_map(|CodeInFrame { text, x, y }| {
            let code = core::Barcode::parse(&text)?;
            Some(core::CodeInFrame {
                code,
                middle: [x, y],
            })
        });
        let news = locked(&self.0).read(codes, now, reading.into());
        news.map(|code| code.to_string())
    }

    /// Stays quiet about a code until it has been out of view for a second.
    pub fn skip(&self, code: &str) {
        if let Some(code) = core::Barcode::parse(code) {
            locked(&self.0).skip(&code);
        }
    }

    /// Lets the codes in view be reported again, except for skipped ones.
    pub fn scan_next(&self) {
        locked(&self.0).scan_next();
    }

    /// A code in view is certain, so what the camera makes of the looks should wait.
    pub fn is_code_in_view(&self) -> bool {
        locked(&self.0).is_code_in_view()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bytes(values: &[f32]) -> Vec<u8> {
        values.iter().flat_map(|v| v.to_le_bytes()).collect()
    }

    fn shop() -> Arc<ProductMatcher> {
        let shop = ProductMatcher::new(3);
        shop.put("milk".into(), &[bytes(&[1.0, 0.0, 0.0])], &[])
            .unwrap();
        shop.put("oat-milk".into(), &[bytes(&[0.8, 0.6, 0.0])], &[])
            .unwrap();
        shop
    }

    const WHOLE: Square = Square {
        x: 0.0,
        y: 0.0,
        side: 1.0,
    };

    /// One spot, with a mask of 2 by 2 pixels that is all or nothing.
    fn look(shop: &ProductMatcher, whole: [f32; 3], spot: [f32; 3], mask: f32) -> Look {
        let embeddings = bytes(&[whole, spot].concat());
        let spotlight = Spotlight::new();
        shop.observe(&embeddings, &bytes(&[mask; 4]), &[], WHOLE, &spotlight)
            .unwrap()
    }

    #[test]
    fn a_product_well_ahead_is_sure_at_once() {
        let seen = look(&shop(), [0.0, 0.0, 1.0], [0.95, -0.2, 0.2], 1.0);
        assert!(matches!(
            seen.news,
            Some(Sighting::Sure { products, .. }) if products.len() == 1 && products[0].product_id == "milk"
        ));
    }

    #[test]
    fn a_frame_between_two_products_offers_both() {
        let shop = shop();
        let between = [0.95, 0.3, 0.0];
        assert!(look(&shop, between, between, 0.0).news.is_none());
        let seen = look(&shop, between, between, 0.0).news;
        assert!(matches!(seen, Some(Sighting::Unsure { choices }) if choices.len() == 2));
    }

    #[test]
    fn a_lesson_can_be_put_back_in() {
        let shop = shop();
        let embeddings = bytes(&[0.0, 0.0, 1.0, 0.0, 3.0, 4.0]);
        let mut mask = [0.0; 9];
        mask[4] = 1.0;
        let lesson = shop.lesson(&embeddings, &bytes(&mask)).unwrap();
        assert_eq!(lesson.embedding, bytes(&[0.0, 0.6, 0.8]));
        assert!(lesson.cut_out.is_some());
        shop.put("tea".into(), &[lesson.embedding], &[]).unwrap();
        assert!(shop.remove("tea"));
    }

    #[test]
    fn a_product_is_known_by_the_other_views_of_its_photo() {
        let shop = shop();
        let photo = bytes(&[0.0, 1.0, 0.0]);
        let turned = [0.0, 0.0, 1.0];
        let view = shop.view(&bytes(&[turned; 2].concat()), &bytes(&[0.0; 4]));
        shop.put("tea".into(), std::slice::from_ref(&photo), &[view.unwrap()])
            .unwrap();
        let seen = look(&shop, turned, turned, 0.0).news;
        assert!(matches!(
            seen,
            Some(Sighting::Sure { products, .. }) if products[0].product_id == "tea"
        ));
        assert!(shop.put("tea".into(), &[photo], &[vec![1, 2]]).is_err());
        assert!(other_views(&[0; 8]).is_err());
    }

    #[test]
    fn an_empty_square_teaches_nothing() {
        let embeddings = bytes(&[0.0, 0.0, 1.0, 0.0, 3.0, 4.0]);
        let lesson = shop().lesson(&embeddings, &bytes(&[0.0; 9])).unwrap();
        assert!(lesson.is_empty);
    }

    #[test]
    fn new_photos_are_compared_with_the_other_products() {
        let shop = shop();
        let photos = [bytes(&[1.0, 0.1, 0.0]), bytes(&[1.0, 0.0, 0.1])];
        let closest = |except: Option<&str>| {
            let found = shop.closest_to(&photos, except.map(str::to_owned));
            found.unwrap().map(|c| c.product_id)
        };
        assert_eq!(closest(None).as_deref(), Some("milk"));
        assert_eq!(closest(Some("milk")), None);
        assert!(shop.closest_to(&[bytes(&[1.0])], None).is_err());
    }

    #[test]
    fn a_misread_code_is_not_reported() {
        let watch = BarcodeWatch::new();
        let read = |text: &str, now| {
            let code = CodeInFrame {
                text: text.into(),
                x: 0.5,
                y: 0.5,
            };
            watch.read(vec![code], now, Reading::Scan)
        };
        assert_eq!(read("4006381333932", 0.0), None);
        assert!(!watch.is_code_in_view());
        assert_eq!(read("4006381333931", 0.1).as_deref(), Some("4006381333931"));
        watch.skip("4006381333931");
        watch.scan_next();
        assert_eq!(read("4006381333931", 0.2), None);
    }

    #[test]
    fn embeddings_of_another_size_are_refused() {
        let longer = bytes(&[1.0, 0.0, 0.0, 0.0]);
        assert!(shop().put("milk".into(), &[longer], &[]).is_err());
        let spotlight = Spotlight::new();
        let seen = shop().observe(&[0; 8], &[], &[], WHOLE, &spotlight);
        assert!(seen.is_err());
    }
}
