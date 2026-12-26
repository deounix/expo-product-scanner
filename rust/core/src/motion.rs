use crate::mask::Point;

/// A turn, a change of size and a shift, in shares of the square.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Motion {
    along: f32,
    across: f32,
    shift: Point,
}

impl Motion {
    pub const NONE: Self = Self {
        along: 1.0,
        across: 0.0,
        shift: [0.0, 0.0],
    };

    /// `growth` and `turn` are small and about `centre`.
    #[must_use]
    pub fn small(growth: f32, turn: f32, [x, y]: Point, [centre_x, centre_y]: Point) -> Self {
        Self {
            along: 1.0 + growth,
            across: turn,
            shift: [
                x - growth * centre_x + turn * centre_y,
                y - turn * centre_x - growth * centre_y,
            ],
        }
    }

    #[must_use]
    pub fn shift(shift: Point) -> Self {
        Self {
            shift,
            ..Self::NONE
        }
    }

    /// About this share of a motion that is itself small.
    #[must_use]
    pub fn part(&self, share: f32) -> Self {
        Self {
            along: 1.0 + (self.along - 1.0) * share,
            across: self.across * share,
            shift: self.shift.map(|v| v * share),
        }
    }

    #[must_use]
    pub fn of(&self, [x, y]: Point) -> Point {
        [
            self.along * x - self.across * y + self.shift[0],
            self.across * x + self.along * y + self.shift[1],
        ]
    }

    /// This one first and `next` after it.
    #[must_use]
    pub fn then(&self, next: &Self) -> Self {
        Self {
            along: next.along * self.along - next.across * self.across,
            across: next.across * self.along + next.along * self.across,
            shift: next.of(self.shift),
        }
    }

    #[must_use]
    pub fn back(&self) -> Self {
        let size = self.along * self.along + self.across * self.across;
        let (along, across) = (self.along / size, -self.across / size);
        let [x, y] = self.shift;
        Self {
            along,
            across,
            shift: [across * y - along * x, -across * x - along * y],
        }
    }

    #[must_use]
    pub fn size(&self) -> f32 {
        self.along.hypot(self.across)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn there_and_back_is_no_motion() {
        let motion = Motion::small(0.1, -0.2, [0.05, 0.3], [0.4, 0.6]);
        let [x, y] = motion.then(&motion.back()).of([0.7, 0.2]);
        assert!((x - 0.7).abs() < 1e-5 && (y - 0.2).abs() < 1e-5);
    }

    #[test]
    fn one_after_the_other() {
        let shift = Motion::small(0.0, 0.0, [0.1, 0.0], [0.0, 0.0]);
        let double = Motion::small(1.0, 0.0, [0.0, 0.0], [0.5, 0.5]);
        let [x, y] = shift.then(&double).of([0.5, 0.5]);
        assert!((x - 0.7).abs() < 1e-5 && (y - 0.5).abs() < 1e-5);
    }
}
