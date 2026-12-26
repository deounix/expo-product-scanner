use std::fmt;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EmbeddingError {
    WrongLength { expected: usize, actual: usize },
    NotFinite,
    Zero,
}

impl fmt::Display for EmbeddingError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::WrongLength { expected, actual } => {
                write!(f, "expected {expected} values, got {actual}")
            }
            Self::NotFinite => f.write_str("embedding contains NaN or infinity"),
            Self::Zero => f.write_str("embedding is all zeros"),
        }
    }
}

impl std::error::Error for EmbeddingError {}

/// Unit-length vector describing one photo or frame.
#[derive(Clone, Debug, PartialEq)]
pub struct Embedding(Vec<f32>);

impl Embedding {
    pub fn new(mut values: Vec<f32>) -> Result<Self, EmbeddingError> {
        let norm = values.iter().map(|v| v * v).sum::<f32>().sqrt();
        if !norm.is_finite() {
            return Err(EmbeddingError::NotFinite);
        }
        if norm <= f32::EPSILON {
            return Err(EmbeddingError::Zero);
        }
        for value in &mut values {
            *value /= norm;
        }
        Ok(Self(values))
    }

    /// Reads little-endian `f32`s, the layout both platforms' models write.
    pub fn from_le_bytes(bytes: &[u8], dimension: usize) -> Result<Self, EmbeddingError> {
        let (chunks, rest) = bytes.as_chunks::<4>();
        if chunks.len() != dimension || !rest.is_empty() {
            return Err(EmbeddingError::WrongLength {
                expected: dimension,
                actual: chunks.len(),
            });
        }
        Self::new(chunks.iter().map(|c| f32::from_le_bytes(*c)).collect())
    }

    #[must_use]
    pub fn to_le_bytes(&self) -> Vec<u8> {
        self.0.iter().flat_map(|v| v.to_le_bytes()).collect()
    }

    /// One byte for each value. The length is lost, but it is always 1.
    #[must_use]
    pub fn to_small_bytes(&self) -> Vec<u8> {
        let (vector, _) = self.quantised();
        vector.into_iter().map(i8::cast_unsigned).collect()
    }

    pub fn from_small_bytes(bytes: &[u8]) -> Result<Self, EmbeddingError> {
        Self::new(bytes.iter().map(|b| f32::from(b.cast_signed())).collect())
    }

    /// The values as `i8` and the size of one step, so `value ≈ i8 * step`.
    pub(crate) fn quantised(&self) -> (Vec<i8>, f32) {
        let values = self.values().iter();
        let peak = values.clone().fold(0.0f32, |peak, v| peak.max(v.abs()));
        let step = peak / f32::from(i8::MAX);
        #[allow(clippy::cast_possible_truncation)]
        let vector = values.map(|v| (v / step).round() as i8).collect();
        (vector, step)
    }

    pub fn mean<'a>(items: impl IntoIterator<Item = &'a Self>) -> Result<Self, EmbeddingError> {
        let mut items = items.into_iter();
        let mut sum = items.next().ok_or(EmbeddingError::Zero)?.0.clone();
        for item in items {
            for (total, value) in sum.iter_mut().zip(&item.0) {
                *total += value;
            }
        }
        Self::new(sum)
    }

    #[must_use]
    pub fn cosine(&self, other: &Self) -> f32 {
        self.0.iter().zip(&other.0).map(|(a, b)| a * b).sum()
    }

    #[must_use]
    pub fn dimension(&self) -> usize {
        self.0.len()
    }

    pub(crate) fn values(&self) -> &[f32] {
        &self.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scales_to_unit_length() {
        let e = Embedding::new(vec![3.0, 4.0]).unwrap();
        assert_eq!(e.values(), [0.6, 0.8]);
    }

    #[test]
    fn rejects_unusable_vectors() {
        assert_eq!(Embedding::new(vec![0.0; 4]), Err(EmbeddingError::Zero));
        assert_eq!(
            Embedding::new(vec![f32::NAN, 1.0]),
            Err(EmbeddingError::NotFinite)
        );
    }

    #[test]
    fn rejects_truncated_bytes() {
        assert_eq!(
            Embedding::from_le_bytes(&[0; 7], 2),
            Err(EmbeddingError::WrongLength {
                expected: 2,
                actual: 1
            })
        );
    }

    #[test]
    fn reads_little_endian_floats() {
        let bytes: Vec<u8> = [3.0f32, 4.0].iter().flat_map(|v| v.to_le_bytes()).collect();
        let e = Embedding::from_le_bytes(&bytes, 2).unwrap();
        assert_eq!(e.values(), [0.6, 0.8]);
    }

    #[test]
    fn one_byte_for_a_value_is_enough() {
        let e = Embedding::new(vec![0.31, -0.62, 0.17, 0.44]).unwrap();
        let bytes = e.to_small_bytes();
        assert_eq!(bytes.len(), 4);
        let read = Embedding::from_small_bytes(&bytes).unwrap();
        assert!(e.cosine(&read) > 0.9999);
        assert!(Embedding::from_small_bytes(&[0; 4]).is_err());
    }
}
