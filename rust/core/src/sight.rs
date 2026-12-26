use crate::{Embedding, EmbeddingError, Mask, mask::Point};

/// A smaller share of the square is dust, or a mistake.
const LEAST_COVER: f32 = 0.02;

/// What the middle has to show to be the thing the photo is about.
const SUBJECT_COVER: f32 = 0.05;

/// Above this a cut-out has ragged edges or missing corners too often to show it to the user.
/// The outline is still good enough to teach the product with.
const MOST_DOUBT: f32 = 0.12;

/// A thing somewhere in the square, described without its surroundings.
#[derive(Clone, Debug)]
pub struct Spot {
    pub embedding: Embedding,
    pub mask: Mask,
}

/// What the model says about one picture.
#[derive(Clone, Debug)]
pub struct Sight {
    pub whole: Embedding,
    /// Row by row over the square. `None` where nothing lies. One large thing fills several.
    pub spots: Vec<Option<Spot>>,
}

/// What a product is taught with.
#[derive(Clone, Debug)]
pub struct Lesson {
    pub embedding: Embedding,
    /// The outline to cut the product out along. `None` when it is not good enough to look at.
    pub cut_out: Option<Vec<Point>>,
    /// Nothing at all was outlined, so this would teach the counter.
    pub is_empty: bool,
}

impl Sight {
    /// Reads the model's two outputs, little-endian `f32`s: the whole square and then every spot as
    /// an embedding, and a mask for every spot.
    pub fn from_le_bytes(
        embeddings: &[u8],
        masks: &[u8],
        dimension: usize,
    ) -> Result<Self, EmbeddingError> {
        let mut embeddings = embeddings.chunks(dimension.max(1) * size_of::<f32>());
        let whole = Embedding::from_le_bytes(embeddings.next().unwrap_or_default(), dimension)?;
        let (values, _) = masks.as_chunks::<4>();
        let pixels = values.len() / embeddings.len().max(1);
        let mut masks = values.chunks(pixels.max(1));
        let spots = embeddings
            .map(|bytes| {
                let values = masks.next().unwrap_or_default();
                let mask = Mask::new(values.iter().map(|v| f32::from_le_bytes(*v)).collect())?;
                if mask.cover() < LEAST_COVER || mask.surroundings(1.0).is_none() {
                    return Ok(None);
                }
                let embedding = Embedding::from_le_bytes(bytes, dimension)?;
                Ok(Some(Spot { embedding, mask }))
            })
            .collect::<Result<_, _>>()?;
        Ok(Self { whole, spots })
    }

    /// The thing in the middle, if there is one and the outline is not the counter's.
    #[must_use]
    pub fn subject(&self) -> Option<&Spot> {
        let middle = self.spots.get(self.spots.len() / 2)?.as_ref()?;
        let is_clear = middle.mask.cover() >= SUBJECT_COVER && !middle.mask.runs_off();
        is_clear.then_some(middle)
    }

    /// The thing in the middle without its surroundings, or else the whole square.
    #[must_use]
    pub fn subject_or_all(&self) -> &Embedding {
        self.subject().map_or(&self.whole, |spot| &spot.embedding)
    }

    /// Each thing once, the subject first and then from large to small.
    #[must_use]
    pub fn things(&self) -> Vec<&Mask> {
        let mut masks: Vec<&Mask> = self.spots.iter().flatten().map(|s| &s.mask).collect();
        masks.sort_by(|a, b| b.cover().total_cmp(&a.cover()));
        let subject = self.subject().map(|spot| &spot.mask);
        let mut things: Vec<&Mask> = Vec::new();
        for mask in subject.into_iter().chain(masks) {
            if !things.iter().any(|known| known.lies_on(mask)) {
                things.push(mask);
            }
        }
        things
    }

    #[must_use]
    pub fn lesson(&self) -> Lesson {
        let clear = self
            .subject()
            .filter(|spot| spot.mask.doubt() <= MOST_DOUBT);
        Lesson {
            embedding: self.subject_or_all().clone(),
            cut_out: clear.map(|spot| spot.mask.outline()),
            is_empty: self.spots.iter().all(Option::is_none),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bytes(values: &[f32]) -> Vec<u8> {
        values.iter().flat_map(|v| v.to_le_bytes()).collect()
    }

    /// Three spots with masks of 8 by 8.
    fn sight(masks: &[[f32; 64]; 3]) -> Sight {
        let embeddings = [1.0, 0.0, 0.0, 1.0, 0.6, 0.8, 0.8, 0.6];
        Sight::from_le_bytes(&bytes(&embeddings), &bytes(&masks.concat()), 2).unwrap()
    }

    const NOTHING: [f32; 64] = [0.0; 64];

    /// A thing that touches the picture's upper and lower edges.
    fn columns(from: usize, to: usize, value: f32) -> [f32; 64] {
        std::array::from_fn(|at| {
            if (from..to).contains(&(at % 8)) {
                value
            } else {
                0.0
            }
        })
    }

    #[test]
    fn empty_spots_are_left_out() {
        let seen = sight(&[NOTHING, columns(2, 5, 1.0), [0.1; 64]]);
        let filled: Vec<bool> = seen.spots.iter().map(Option::is_some).collect();
        assert_eq!(filled, [false, true, false]);
    }

    #[test]
    fn refuses_outputs_of_another_size() {
        let embeddings = bytes(&[1.0, 0.0, 0.0, 1.0]);
        assert!(Sight::from_le_bytes(&embeddings, &bytes(&[1.0; 15]), 2).is_err());
        assert!(Sight::from_le_bytes(&embeddings, &[], 3).is_err());
        assert!(Sight::from_le_bytes(&[], &[], 2).is_err());
    }

    #[test]
    fn a_lesson_is_empty_only_when_nothing_is_outlined() {
        assert!(sight(&[NOTHING; 3]).lesson().is_empty);
        // It reaches past the picture on every side, so it is no subject, but it is there.
        let filling = sight(&[NOTHING, [1.0; 64], NOTHING]);
        assert!(filling.subject().is_none());
        assert!(!filling.lesson().is_empty);
    }

    #[test]
    fn a_lesson_is_about_the_thing_in_the_middle() {
        let lesson = sight(&[NOTHING, columns(2, 5, 1.0), columns(6, 8, 1.0)]).lesson();
        assert_eq!(lesson.embedding.values(), [0.6, 0.8]);
        assert!(lesson.cut_out.is_some_and(|edge| edge.len() > 3));
    }

    #[test]
    fn a_lesson_without_a_middle_takes_the_whole_square() {
        let lesson = sight(&[columns(0, 1, 1.0), NOTHING, NOTHING]).lesson();
        assert_eq!(lesson.embedding.values(), [1.0, 0.0]);
        assert!(lesson.cut_out.is_none());
    }

    #[test]
    fn a_lesson_is_never_about_the_counter() {
        let lesson = sight(&[NOTHING, columns(0, 7, 1.0), NOTHING]).lesson();
        assert_eq!(lesson.embedding.values(), [1.0, 0.0]);
        assert!(lesson.cut_out.is_none());
    }

    #[test]
    fn a_vague_outline_teaches_but_is_not_cut_out() {
        let lesson = sight(&[NOTHING, columns(2, 5, 0.7), NOTHING]).lesson();
        assert_eq!(lesson.embedding.values(), [0.6, 0.8]);
        assert!(lesson.cut_out.is_none());
    }

    #[test]
    fn a_thing_in_several_spots_counts_once() {
        let twice = sight(&[columns(1, 4, 1.0), columns(1, 4, 1.0), columns(6, 8, 1.0)]);
        assert_eq!(twice.things().len(), 2);
        assert_eq!(sight(&[NOTHING; 3]).things().len(), 0);
    }
}
