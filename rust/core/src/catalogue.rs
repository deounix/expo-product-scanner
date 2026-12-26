use crate::{Embedding, EmbeddingError};

#[derive(Clone, Debug, PartialEq)]
pub struct Candidate {
    pub product_id: String,
    pub score: f32,
}

/// How much closer one photo has to be than the average of all of them to count instead.
///
/// The average is the better judge while most photos show the side held up to the camera. With one
/// photo of the front and four of the back it scores the front too low, and then the front photo
/// counts by itself.
const ONE_PHOTO_MARGIN: f32 = 0.05;

/// Photos this close to a product are most likely of the same one, taught again under another name.
const LOOKS_LIKE: f32 = 0.85;

/// Every taught product.
#[derive(Debug)]
pub struct Catalogue {
    dimension: usize,
    products: Vec<Product>,
}

/// The average of the photos, the photos themselves and the other views of them, back to back.
///
/// Vectors are `i8`: a quarter of the memory of `f32`, faster to scan, and still exact enough to
/// rank by.
#[derive(Debug)]
struct Product {
    id: String,
    vectors: Vec<i8>,
    /// The size of one `i8` step in each vector.
    steps: Vec<f32>,
}

impl Product {
    fn new(id: String, photos: &[Embedding], views: &[Embedding]) -> Result<Self, EmbeddingError> {
        let average = Embedding::mean(photos)?;
        let count = 1 + photos.len() + views.len();
        let mut vectors = Vec::with_capacity(count * average.dimension());
        let mut steps = Vec::with_capacity(count);
        for embedding in std::iter::once(&average).chain(photos).chain(views) {
            let (vector, step) = embedding.quantised();
            vectors.extend(vector);
            steps.push(step);
        }
        Ok(Self { id, vectors, steps })
    }

    fn score(&self, query: &[i8], query_step: f32) -> f32 {
        let mut scores =
            self.vectors
                .chunks_exact(query.len())
                .zip(&self.steps)
                .map(|(vector, step)| {
                    #[allow(clippy::cast_precision_loss)]
                    let product = dot(query, vector) as f32;
                    product * query_step * step
                });
        let average = scores.next().unwrap_or(f32::NEG_INFINITY);
        scores.fold(average, |best, photo| best.max(photo - ONE_PHOTO_MARGIN))
    }
}

impl Catalogue {
    #[must_use]
    pub fn new(dimension: usize) -> Self {
        Self {
            dimension,
            products: Vec::new(),
        }
    }

    /// Adds a product, or replaces it if it is already known. The views are the photos as they would
    /// look with the product turned, leaned or in dim light. They stay out of the average.
    pub fn put(
        &mut self,
        id: String,
        photos: &[Embedding],
        views: &[Embedding],
    ) -> Result<(), EmbeddingError> {
        let mut all = photos.iter().chain(views);
        if let Some(odd) = all.find(|p| p.dimension() != self.dimension) {
            return Err(EmbeddingError::WrongLength {
                expected: self.dimension,
                actual: odd.dimension(),
            });
        }
        let product = Product::new(id, photos, views)?;
        self.remove(&product.id);
        self.products.push(product);
        Ok(())
    }

    pub fn remove(&mut self, id: &str) -> bool {
        let Some(at) = self.products.iter().position(|p| p.id == id) else {
            return false;
        };
        self.products.remove(at);
        true
    }

    /// The product that these photos taken together look most like, if one looks like it a lot.
    pub fn looks_like(
        &self,
        photos: &[Embedding],
        except_id: Option<&str>,
    ) -> Result<Option<Candidate>, EmbeddingError> {
        let closest = self.closest(&Embedding::mean(photos)?, 2);
        let mut others = closest
            .into_iter()
            .filter(|c| except_id != Some(c.product_id.as_str()));
        Ok(others.next().filter(|c| c.score >= LOOKS_LIKE))
    }

    /// The `limit` closest products, best first.
    #[must_use]
    pub fn closest(&self, query: &Embedding, limit: usize) -> Vec<Candidate> {
        if query.dimension() != self.dimension || self.dimension == 0 {
            return Vec::new();
        }
        let (query, query_step) = query.quantised();
        let mut best: Vec<(f32, &Product)> = Vec::with_capacity(limit + 1);
        for product in &self.products {
            let score = product.score(&query, query_step);
            let rank = best.partition_point(|(s, _)| *s >= score);
            if rank < limit {
                best.insert(rank, (score, product));
                best.truncate(limit);
            }
        }
        best.into_iter()
            .map(|(score, product)| Candidate {
                product_id: product.id.clone(),
                score,
            })
            .collect()
    }
}

fn dot(a: &[i8], b: &[i8]) -> i32 {
    a.iter()
        .zip(b)
        .map(|(&x, &y)| i32::from(x) * i32::from(y))
        .sum()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn embedding(values: &[f32]) -> Embedding {
        Embedding::new(values.to_vec()).unwrap()
    }

    fn shop() -> Catalogue {
        let mut shop = Catalogue::new(3);
        shop.put("milk".into(), &[embedding(&[1.0, 0.0, 0.0])], &[])
            .unwrap();
        shop.put("cola".into(), &[embedding(&[0.0, 1.0, 0.0])], &[])
            .unwrap();
        shop.put("rice".into(), &[embedding(&[0.0, 0.0, 1.0])], &[])
            .unwrap();
        shop
    }

    fn ids(found: &[Candidate]) -> Vec<&str> {
        found.iter().map(|c| c.product_id.as_str()).collect()
    }

    #[test]
    fn ranks_best_first() {
        let found = shop().closest(&embedding(&[0.2, 0.9, 0.4]), 2);
        assert_eq!(ids(&found), ["cola", "rice"]);
    }

    #[test]
    fn scores_match_cosine() {
        let taught = embedding(&[0.31, -0.62, 0.17, 0.44]);
        let seen = embedding(&[0.29, -0.50, 0.33, 0.41]);
        let mut shop = Catalogue::new(4);
        shop.put("tea".into(), std::slice::from_ref(&taught), &[])
            .unwrap();
        let score = shop.closest(&seen, 1)[0].score;
        assert!((score - taught.cosine(&seen)).abs() < 0.01);
    }

    #[test]
    fn one_front_counts_among_photos_of_the_back() {
        let front = embedding(&[1.0, 0.0, 0.0]);
        let back = embedding(&[0.0, 1.0, 0.0]);
        let mut shop = Catalogue::new(3);
        shop.put("tea".into(), &[front.clone(), back.clone(), back], &[])
            .unwrap();
        let score = shop.closest(&front, 1)[0].score;
        assert!((score - (1.0 - ONE_PHOTO_MARGIN)).abs() < 0.01);
    }

    #[test]
    fn a_view_counts_like_one_photo_and_not_in_the_average() {
        let (upright, turned) = (embedding(&[1.0, 0.0, 0.0]), embedding(&[0.0, 1.0, 0.0]));
        let mut shop = Catalogue::new(3);
        shop.put(
            "tea".into(),
            std::slice::from_ref(&upright),
            &vec![turned.clone(); 7],
        )
        .unwrap();
        let score = |seen| shop.closest(&seen, 1)[0].score;
        assert!((score(upright) - 1.0).abs() < 0.01);
        assert!((score(turned) - (1.0 - ONE_PHOTO_MARGIN)).abs() < 0.01);
    }

    #[test]
    fn teaching_again_replaces_the_old_photos() {
        let mut shop = shop();
        shop.put("milk".into(), &[embedding(&[0.0, 1.0, 1.0])], &[])
            .unwrap();
        assert_eq!(shop.products.len(), 3);
        let found = shop.closest(&embedding(&[0.0, 1.0, 1.0]), 1);
        assert_eq!(ids(&found), ["milk"]);
    }

    #[test]
    fn a_failed_put_keeps_the_existing_product() {
        let mut shop = shop();
        assert!(shop.put("milk".into(), &[], &[]).is_err());
        assert!(
            shop.put("milk".into(), &[embedding(&[1.0, 0.0])], &[])
                .is_err()
        );
        assert_eq!(
            ids(&shop.closest(&embedding(&[1.0, 0.0, 0.0]), 1)),
            ["milk"]
        );
    }

    #[test]
    fn a_removed_product_is_not_found() {
        let mut shop = shop();
        assert!(shop.remove("milk"));
        assert!(!shop.remove("milk"));
        assert_eq!(
            ids(&shop.closest(&embedding(&[0.0, 0.0, 1.0]), 1)),
            ["rice"]
        );
    }

    #[test]
    fn photos_of_a_product_that_is_already_there_look_like_it() {
        let shop = shop();
        let photos = [embedding(&[1.0, 0.1, 0.0]), embedding(&[1.0, 0.0, 0.2])];
        let found = |except| shop.looks_like(&photos, except).unwrap();
        assert_eq!(found(None).unwrap().product_id, "milk");
        assert_eq!(found(Some("milk")), None);
        assert_eq!(found(Some("cola")).unwrap().product_id, "milk");

        let between = [embedding(&[1.0, 1.0, 0.0])];
        assert_eq!(shop.looks_like(&between, None), Ok(None));
        assert_eq!(shop.looks_like(&[], None), Err(EmbeddingError::Zero));
    }

    #[test]
    fn empty_shop_finds_nothing() {
        assert!(
            Catalogue::new(2)
                .closest(&embedding(&[1.0, 0.0]), 3)
                .is_empty()
        );
    }
}
