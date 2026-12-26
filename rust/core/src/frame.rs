use crate::mask::{Point, share_of, whole};

/// Halvings of the small picture. Things that moved far are found in the smallest one first.
pub const LEVELS: usize = 3;

/// The brightness of a square picture.
#[derive(Clone, Debug)]
pub struct Grey {
    side: usize,
    values: Vec<f32>,
}

impl Grey {
    #[must_use]
    pub fn side(&self) -> usize {
        self.side
    }

    #[must_use]
    pub fn get(&self, column: usize, row: usize) -> f32 {
        self.values
            .get(row * self.side + column)
            .copied()
            .unwrap_or(0.0)
    }

    /// How the brightness changes to the right and downwards, per pixel. Not on the rim.
    #[must_use]
    pub fn slope(&self, column: usize, row: usize) -> Point {
        [
            (self.get(column + 1, row) - self.get(column - 1, row)) / 2.0,
            (self.get(column, row + 1) - self.get(column, row - 1)) / 2.0,
        ]
    }

    /// `None` outside the picture.
    #[must_use]
    pub fn at(&self, [x, y]: Point) -> Option<f32> {
        let place = |v: f32| v * share_of(self.side) - 0.5;
        let (x, y) = (place(x), place(y));
        let last = share_of(self.side - 1);
        if !(0.0..last).contains(&x) || !(0.0..last).contains(&y) {
            return None;
        }
        let start = whole(y) * self.side + whole(x);
        let (right, below) = (x.fract(), y.fract());
        let upper = self.values.get(start..start + 2)?;
        let lower = self.values.get(start + self.side..start + self.side + 2)?;
        let (&[left, next], &[lower, lower_next]) = (upper, lower) else {
            return None;
        };
        let upper = left + (next - left) * right;
        Some(upper + (lower + (lower_next - lower) * right - upper) * below)
    }

    fn halved(&self) -> Self {
        let side = self.side / 2;
        let rows = self.values.chunks_exact(2 * self.side).take(side);
        let values = rows
            .flat_map(|rows| {
                let (upper, lower) = rows.split_at(self.side);
                let pairs = upper
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .zip(lower.as_chunks::<2>().0);
                pairs.map(|([a, b], [c, d])| (a + b + c + d) / 4.0)
            })
            .collect();
        Self { side, values }
    }
}

/// A small copy of the guide square, enough to follow things from one frame to the next.
#[derive(Clone, Debug)]
pub struct Frame {
    levels: [Grey; LEVELS],
}

impl Frame {
    /// Takes the brightness of the guide square, upright, row by row.
    #[must_use]
    pub fn new(pixels: &[u8]) -> Option<Self> {
        let side = pixels.len().isqrt();
        if side * side != pixels.len() || side < 8 << LEVELS {
            return None;
        }
        let large = Grey {
            side,
            values: pixels.iter().map(|v| f32::from(*v)).collect(),
        };
        let half = large.halved();
        let quarter = half.halved();
        Some(Self {
            levels: [large, half, quarter],
        })
    }

    /// From large to small.
    pub fn levels(&self) -> std::slice::Iter<'_, Grey> {
        self.levels.iter()
    }
}
