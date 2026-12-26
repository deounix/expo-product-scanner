use crate::{EmbeddingError, motion::Motion};

/// Counts as part of the thing.
const INSIDE: f32 = 0.5;

/// Between these the model has not made up its mind.
const DOUBT: std::ops::Range<f32> = 0.2..0.8;

/// An outline on more of the picture's edge than this is as likely the counter's as the product's.
/// A lower limit would also refuse real cartons that fill the square.
const MOST_RIM: f32 = 0.5;

/// A thing on more of an edge than this goes on behind it.
const MOST_CUT: f32 = 0.12;

/// How many points of an edge on either side are averaged into one, twice over.
const SMOOTHED: usize = 4;

/// Shares of the picture, with the origin at the top left.
pub type Point = [f32; 2];

/// A square part of the guide square, in shares of its side.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Square {
    pub x: f32,
    pub y: f32,
    pub side: f32,
}

impl Square {
    pub const WHOLE: Self = Self {
        x: 0.0,
        y: 0.0,
        side: 1.0,
    };

    /// Where a part of this square lies in the whole one.
    #[must_use]
    pub fn part(self, inner: Self) -> Self {
        Self {
            x: self.x + inner.x * self.side,
            y: self.y + inner.y * self.side,
            side: inner.side * self.side,
        }
    }

    /// Grown about its middle if it is smaller than this, without leaving the whole square.
    #[must_use]
    pub fn at_least(self, side: f32) -> Self {
        if self.side >= side {
            return self;
        }
        let start = |at: f32| (at + (self.side - side) / 2.0).clamp(0.0, 1.0 - side);
        Self {
            x: start(self.x),
            y: start(self.y),
            side,
        }
    }

    #[must_use]
    pub fn holds(self, [x, y]: Point) -> bool {
        let is_within = |at: f32, start: f32| (start..start + self.side).contains(&at);
        is_within(x, self.x) && is_within(y, self.y)
    }

    /// 1 for the same square, 0 for two that do not touch.
    #[must_use]
    pub fn overlap(self, other: Self) -> f32 {
        let along = |a: f32, b: f32| ((a + self.side).min(b + other.side) - a.max(b)).max(0.0);
        let shared = along(self.x, other.x) * along(self.y, other.y);
        shared / (self.side * self.side + other.side * other.side - shared)
    }
}

/// Where one thing lies in a square picture: 1 on the thing, 0 around it.
#[derive(Clone, Debug, PartialEq)]
pub struct Mask {
    side: usize,
    values: Vec<f32>,
}

impl Mask {
    /// Takes the rows of a square picture, top to bottom.
    pub fn new(values: Vec<f32>) -> Result<Self, EmbeddingError> {
        let side = values.len().isqrt();
        if side * side != values.len() {
            return Err(EmbeddingError::WrongLength {
                expected: side * side,
                actual: values.len(),
            });
        }
        Ok(Self { side, values })
    }

    /// The share of the picture the thing takes up.
    #[must_use]
    pub fn cover(&self) -> f32 {
        self.values.iter().sum::<f32>() / share_of(self.values.len())
    }

    /// Whether this may well be the counter. An outline this large says little anyway.
    #[must_use]
    pub fn runs_off(&self) -> bool {
        let rim = self.values.iter().enumerate();
        let rim = rim.filter(|(at, _)| self.is_rim(*at));
        let (inside, all) = rim.fold((0, 0), |(inside, all), (_, value)| {
            (inside + usize::from(*value > INSIDE), all + 1)
        });
        share_of(inside) > MOST_RIM * share_of(all)
    }

    /// Where the thing is between the left side, 0, and the right side, 1.
    #[must_use]
    pub fn from_left(&self) -> f32 {
        let columns = (0..self.side).cycle().map(|column| share_of(column) + 0.5);
        let weighted = columns
            .zip(&self.values)
            .map(|(column, value)| column * value);
        let total = self.values.iter().sum::<f32>().max(f32::EPSILON);
        weighted.sum::<f32>() / total / share_of(self.side)
    }

    /// 1 when both show the same thing, 0 when they do not touch.
    #[must_use]
    pub fn overlap(&self, other: &Self) -> f32 {
        let (shared, own, others) = self.shared_with(other);
        share_of(shared) / share_of((own + others - shared).max(1))
    }

    /// Whether the smaller of the two lies mostly on the larger one.
    #[must_use]
    pub fn lies_on(&self, other: &Self) -> bool {
        let (shared, own, others) = self.shared_with(other);
        shared * 2 > own.min(others)
    }

    /// How much of this one lies on the other.
    #[must_use]
    pub fn share_on(&self, other: &Self) -> f32 {
        let (shared, own, _) = self.shared_with(other);
        share_of(shared) / share_of(own.max(1))
    }

    /// Everything that is in one of the two.
    #[must_use]
    pub fn joined(&self, other: &Self) -> Self {
        self.with(other, f32::max)
    }

    /// What is left of it next to the other one.
    #[must_use]
    pub fn without(&self, other: &Self) -> Self {
        self.with(other, |own, other| if other > INSIDE { 0.0 } else { own })
    }

    fn with(&self, other: &Self, value: impl Fn(f32, f32) -> f32) -> Self {
        let values = self.values.iter().zip(&other.values);
        Self {
            side: self.side,
            values: values.map(|(own, other)| value(*own, *other)).collect(),
        }
    }

    /// Its parts that hang together by less than twice `reach` pixels, or not at all.
    #[must_use]
    pub fn pieces(&self, reach: usize) -> Vec<Self> {
        let is_outside: Vec<bool> = self.values.iter().map(|v| *v <= INSIDE).collect();
        let mut rest: Vec<bool> = self.near(&is_outside, reach).iter().map(|v| !v).collect();
        let mut pieces = Vec::new();
        while let Some(at) = rest.iter().position(|is_left| *is_left) {
            let piece = self.reached([at], &rest);
            for (rest, is_taken) in rest.iter_mut().zip(&piece) {
                *rest &= !is_taken;
            }
            let values = self.values.iter().zip(self.near(&piece, reach));
            pieces.push(Self {
                side: self.side,
                values: values
                    .map(|(v, is_kept)| if is_kept { *v } else { 0.0 })
                    .collect(),
            });
        }
        pieces
    }

    /// Whether the edge of a closer look cuts through the thing. The edge of the whole square hides
    /// nothing that could be seen elsewhere.
    #[must_use]
    pub fn is_cut_off(&self, part: Square) -> bool {
        let last = self.side.saturating_sub(1);
        let is_inner = |edge: f32| (0.001..0.999).contains(&edge);
        let sides = [
            (is_inner(part.x), 0, self.side),
            (is_inner(part.x + part.side), last, self.side),
            (is_inner(part.y), 0, 1),
            (is_inner(part.y + part.side), last * self.side, 1),
        ];
        sides.iter().any(|(is_inner, start, step)| {
            let line = self.values.iter().skip(*start).step_by(*step);
            let inside = line.take(self.side).filter(|v| **v > INSIDE).count();
            *is_inner && share_of(inside) > MOST_CUT * share_of(self.side)
        })
    }

    /// A square of this size, at most 1, over the end that lies furthest from the middle.
    #[must_use]
    pub fn end(&self, side: f32) -> Option<Square> {
        let ([middle_x, middle_y], _) = self.middle_and_reach()?;
        let inside = self
            .places()
            .zip(&self.values)
            .filter(|(_, v)| **v > INSIDE);
        let away = |[x, y]: Point| (x - middle_x).hypot(y - middle_y);
        let (furthest, _) = inside.max_by(|(a, _), (b, _)| away(*a).total_cmp(&away(*b)))?;
        let start = |end: f32, middle: f32| {
            let back = (end - middle).abs().min(side / 2.0);
            let centre = end - back.copysign(end - middle);
            (centre - side / 2.0).clamp(0.0, 1.0 - side)
        };
        Some(Square {
            x: start(furthest[0], middle_x),
            y: start(furthest[1], middle_y),
            side,
        })
    }

    /// Whether its middle lies there.
    #[must_use]
    pub fn is_in(&self, square: Square) -> bool {
        self.middle_and_reach()
            .is_some_and(|(middle, _)| square.holds(middle))
    }

    fn shared_with(&self, other: &Self) -> (usize, usize, usize) {
        self.values
            .iter()
            .zip(&other.values)
            .fold((0, 0, 0), |(shared, own, others), (a, b)| {
                let (a, b) = (*a > INSIDE, *b > INSIDE);
                (
                    shared + usize::from(a && b),
                    own + usize::from(a),
                    others + usize::from(b),
                )
            })
    }

    /// How much of the thing the model is unsure about, compared with its size.
    #[must_use]
    pub fn doubt(&self) -> f32 {
        let unsure = self.values.iter().filter(|v| DOUBT.contains(*v)).count();
        let inside = self.values.iter().filter(|v| **v > INSIDE).count();
        share_of(unsure) / share_of(inside.max(1))
    }

    /// Halfway between this mask and an earlier one, which takes the flicker out.
    #[must_use]
    pub fn blended(&self, earlier: &Self) -> Self {
        let values = self.values.iter().zip(&earlier.values);
        Self {
            side: self.side,
            values: values.map(|(now, before)| (now + before) / 2.0).collect(),
        }
    }

    /// A square with the thing in the middle and some room around it. Stays inside the picture.
    #[must_use]
    pub fn surroundings(&self, room: f32) -> Option<Square> {
        let (mut left, mut top, mut right, mut bottom) = (self.side, self.side, 0, 0);
        for (at, _) in self.values.iter().enumerate().filter(|(_, v)| **v > INSIDE) {
            let (row, column) = (at / self.side, at % self.side);
            (left, right) = (left.min(column), right.max(column + 1));
            (top, bottom) = (top.min(row), bottom.max(row + 1));
        }
        let longest = right.checked_sub(left)?.max(bottom.checked_sub(top)?);
        let side = (share_of(longest) / share_of(self.side) * room).min(1.0);
        let start = |from: usize, to: usize| {
            let middle = share_of(from + to) / 2.0 / share_of(self.side);
            (middle - side / 2.0).clamp(0.0, 1.0 - side)
        };
        Some(Square {
            x: start(left, right),
            y: start(top, bottom),
            side,
        })
    }

    /// The edge without the small waves the model leaves in it.
    #[must_use]
    pub fn outline(&self) -> Vec<Point> {
        calmed(&self.edge(), SMOOTHED)
    }

    /// Whether a place belongs to the thing, or is right beside it.
    #[must_use]
    pub fn holds(&self, [x, y]: Point) -> bool {
        self.sample([x, y]) > 0.3
    }

    fn sample(&self, [x, y]: Point) -> f32 {
        let place = |v: f32| (v * share_of(self.side) + 0.5).clamp(0.0, share_of(self.side) + 0.5);
        let (x, y) = (place(x), place(y));
        let (column, row) = (whole(x), whole(y));
        let across = |row: usize| {
            let (left, right) = (self.value(column, row), self.value(column + 1, row));
            left + (right - left) * x.fract()
        };
        let (upper, lower) = (across(row), across(row + 1));
        upper + (lower - upper) * y.fract()
    }

    /// The same thing after it moved.
    #[must_use]
    pub fn moved(&self, motion: &Motion) -> Self {
        let back = motion.back();
        Self {
            side: self.side,
            values: self
                .places()
                .map(|place| self.sample(back.of(place)))
                .collect(),
        }
    }

    /// This mask of a part of the square, as it lies in the whole one.
    #[must_use]
    pub fn placed(&self, part: Square) -> Self {
        let values = self.places().map(|[x, y]| {
            let place = [(x - part.x) / part.side, (y - part.y) / part.side];
            let is_inside = place.iter().all(|v| (0.0..1.0).contains(v));
            if is_inside { self.sample(place) } else { 0.0 }
        });
        Self {
            side: self.side,
            values: values.collect(),
        }
    }

    fn places(&self) -> impl Iterator<Item = Point> {
        let share = |at: usize| (share_of(at) + 0.5) / share_of(self.side);
        (0..self.values.len()).map(move |at| [share(at % self.side), share(at / self.side)])
    }

    /// The middle of the thing and how far it reaches from there on average. `None` when there is none.
    #[must_use]
    pub fn middle_and_reach(&self) -> Option<(Point, f32)> {
        let side = share_of(self.side);
        let places = || {
            let inside = self.values.iter().enumerate().filter(|(_, v)| **v > INSIDE);
            inside.map(|(at, _)| {
                [
                    (share_of(at % self.side) + 0.5) / side,
                    (share_of(at / self.side) + 0.5) / side,
                ]
            })
        };
        let count = places().count();
        if count == 0 {
            return None;
        }
        let middle = places()
            .fold([0.0, 0.0], |[x, y], [next_x, next_y]| {
                [x + next_x, y + next_y]
            })
            .map(|v| v / share_of(count));
        let spread: f32 = places()
            .map(|[x, y]| (x - middle[0]).powi(2) + (y - middle[1]).powi(2))
            .sum();
        Some((middle, (spread / share_of(count)).sqrt().max(1.0 / side)))
    }

    /// Without whatever hangs on by less than twice `reach` pixels. The rest keeps its corners.
    #[must_use]
    pub fn trimmed(&self, reach: usize) -> Self {
        let is_outside: Vec<bool> = self.values.iter().map(|v| *v <= INSIDE).collect();
        let rim = (0..is_outside.len()).filter(|at| self.is_rim(*at));
        // Dark print can leave holes, and those would be cut open.
        let around = self.reached(rim, &is_outside);
        let core: Vec<bool> = self.near(&around, reach).iter().map(|v| !v).collect();
        let kept = self.near(&self.largest_piece(&core), reach + 1);
        let values = self.values.iter().zip(kept);
        Self {
            side: self.side,
            values: values
                .map(|(v, is_kept)| if is_kept { *v } else { 0.0 })
                .collect(),
        }
    }

    fn is_rim(&self, at: usize) -> bool {
        let last = self.side.saturating_sub(1);
        let (row, column) = (at / self.side, at % self.side);
        row.min(column) == 0 || row.max(column) == last
    }

    /// Every pixel at most `reach` away from one of these.
    fn near(&self, these: &[bool], reach: usize) -> Vec<bool> {
        let mut near = vec![false; these.len()];
        let within = |at: usize| at.saturating_sub(reach)..(at + reach + 1).min(self.side);
        for (at, _) in these.iter().enumerate().filter(|(_, is_one)| **is_one) {
            let (row, column) = (at / self.side, at % self.side);
            for (y, x) in within(row).flat_map(|y| within(column).map(move |x| (y, x))) {
                let away = y.abs_diff(row).pow(2) + x.abs_diff(column).pow(2);
                if let Some(near) = near.get_mut(y * self.side + x) {
                    *near |= away <= reach * reach;
                }
            }
        }
        near
    }

    fn largest_piece(&self, these: &[bool]) -> Vec<bool> {
        let mut rest = these.to_vec();
        let mut largest = (0, vec![false; these.len()]);
        for at in 0..these.len() {
            if rest.get(at) != Some(&true) {
                continue;
            }
            let piece = self.reached([at], &rest);
            for (rest, is_taken) in rest.iter_mut().zip(&piece) {
                *rest &= !is_taken;
            }
            let size = piece.iter().filter(|v| **v).count();
            if size > largest.0 {
                largest = (size, piece);
            }
        }
        largest.1
    }

    /// What can be reached from here, sideways, up and down, without leaving the open pixels.
    fn reached(&self, from: impl IntoIterator<Item = usize>, open: &[bool]) -> Vec<bool> {
        let mut reached = vec![false; open.len()];
        let mut next: Vec<usize> = from.into_iter().collect();
        while let Some(at) = next.pop() {
            let is_open = open.get(at).copied().unwrap_or(false);
            let Some(known) = reached.get_mut(at).filter(|known| is_open && !**known) else {
                continue;
            };
            *known = true;
            let column = at % self.side;
            next.extend(at.checked_sub(self.side));
            next.push(at + self.side);
            next.extend((column > 0).then(|| at - 1));
            next.extend((column + 1 < self.side).then_some(at + 1));
        }
        reached
    }

    /// Follows the edge of the largest piece, ignoring holes in it. The last point joins the first.
    /// Empty when there is nothing to follow.
    #[must_use]
    pub fn edge(&self) -> Vec<Point> {
        let mut links = self.links();
        let mut largest = (0.0, Vec::new());
        for start in 0..links.len() {
            let mut points = Vec::new();
            let mut crossing = start;
            while let Some(next) = links.get_mut(crossing).and_then(Option::take) {
                points.push(self.point_at(crossing));
                crossing = next;
            }
            let area = area(&points);
            if area > largest.0 {
                largest = (area, points);
            }
        }
        largest.1
    }

    /// The grid has a ring of nothing around the picture, so a thing cut off by it still has an edge.
    fn grid_width(&self) -> usize {
        self.side + 2
    }

    fn value(&self, column: usize, row: usize) -> f32 {
        let inner = 1..=self.side;
        if !inner.contains(&column) || !inner.contains(&row) {
            return 0.0;
        }
        let at = (row - 1) * self.side + column - 1;
        self.values.get(at).copied().unwrap_or(0.0)
    }

    /// Lines between neighbouring grid points. Even ones go right from their point, odd ones down.
    fn line(&self, column: usize, row: usize, down: bool) -> usize {
        (row * self.grid_width() + column) * 2 + usize::from(down)
    }

    /// For every line where the edge enters a cell, the line where it leaves again.
    fn links(&self) -> Vec<Option<usize>> {
        let mut links = vec![None; self.grid_width() * self.grid_width() * 2];
        for row in 0..=self.side {
            for column in 0..=self.side {
                // Clockwise from the top left, each corner with the line that follows it.
                let corners = [
                    (self.value(column, row), self.line(column, row, false)),
                    (
                        self.value(column + 1, row),
                        self.line(column + 1, row, true),
                    ),
                    (
                        self.value(column + 1, row + 1),
                        self.line(column, row + 1, false),
                    ),
                    (self.value(column, row + 1), self.line(column, row, true)),
                ]
                .map(|(value, line)| (value > INSIDE, line));
                for first in 0..corners.len() {
                    let mut clockwise = corners.iter().cycle().skip(first + 3);
                    let Some((false, entry)) = clockwise.next() else {
                        continue;
                    };
                    let inside = clockwise.take_while(|(is_inside, _)| *is_inside);
                    if let (Some((_, exit)), Some(link)) = (inside.last(), links.get_mut(*entry)) {
                        *link = Some(*exit);
                    }
                }
            }
        }
        links
    }

    /// Where the edge crosses a line, judged by the values at both ends of it.
    fn point_at(&self, line: usize) -> Point {
        let (row, column) = (line / 2 / self.grid_width(), line / 2 % self.grid_width());
        let is_down = line % 2 == 1;
        let (next_column, next_row) = if is_down {
            (column, row + 1)
        } else {
            (column + 1, row)
        };
        let (from, to) = (self.value(column, row), self.value(next_column, next_row));
        let along = (INSIDE - from) / (to - from);
        let (x, y) = if is_down { (0.0, along) } else { (along, 0.0) };
        [self.share_across(column, x), self.share_across(row, y)]
    }

    fn share_across(&self, at: usize, along: f32) -> f32 {
        ((share_of(at) + along - 0.5) / share_of(self.side)).clamp(0.0, 1.0)
    }
}

/// A closed line without its small waves.
#[must_use]
pub fn calmed(line: &[Point], most: usize) -> Vec<Point> {
    let reach = most.min(line.len() / 8);
    let calm = averaged(&averaged(line, reach), reach);
    // Averaging cuts corners off. Doing it again shows how much, and that is given back.
    let calmer = averaged(&averaged(&calm, reach), reach);
    let give_back = |once: f32, twice: f32| (2.0 * once - twice).clamp(0.0, 1.0);
    calm.iter()
        .zip(&calmer)
        .map(|([x, y], [calmer_x, calmer_y])| [give_back(*x, *calmer_x), give_back(*y, *calmer_y)])
        .collect()
}

/// Every point of a closed line in the middle of its neighbours, `reach` to either side.
fn averaged(points: &[Point], reach: usize) -> Vec<Point> {
    let count = 2 * reach + 1;
    let start = points.len().saturating_sub(reach);
    (0..points.len())
        .map(|at| {
            let near = points.iter().cycle().skip(start + at).take(count);
            let [x, y] = near.fold([0.0, 0.0], |[x, y], [next_x, next_y]| {
                [x + next_x, y + next_y]
            });
            [x / share_of(count), y / share_of(count)]
        })
        .collect()
}

/// Positive for the outside of a thing, negative for a hole in it.
fn area(points: &[Point]) -> f32 {
    let after = points.iter().cycle().skip(1);
    points
        .iter()
        .zip(after)
        .map(|([x, y], [next_x, next_y])| next_x * y - x * next_y)
        .sum::<f32>()
        / 2.0
}

#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "a place inside a picture"
)]
pub(crate) fn whole(value: f32) -> usize {
    value as usize
}

#[expect(
    clippy::cast_precision_loss,
    reason = "a mask has a few thousand pixels"
)]
pub(crate) fn share_of(count: usize) -> f32 {
    count as f32
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mask(rows: &[&str]) -> Mask {
        let pixels = rows.iter().flat_map(|row| row.chars());
        Mask::new(pixels.map(|c| if c == '#' { 1.0 } else { 0.0 }).collect()).unwrap()
    }

    fn area_of(rows: &[&str]) -> f32 {
        area(&mask(rows).edge())
    }

    #[test]
    fn has_to_be_square() {
        assert!(Mask::new(vec![0.0; 15]).is_err());
    }

    #[test]
    fn overlap_compares_places() {
        let left = mask(&["##..", "##..", "##..", "##.."]);
        let middle = mask(&[".##.", ".##.", ".##.", ".##."]);
        let right = mask(&["..##", "..##", "..##", "..##"]);
        assert!((left.overlap(&left) - 1.0).abs() < 1e-6);
        assert!((left.overlap(&middle) - 1.0 / 3.0).abs() < 1e-6);
        assert!(left.overlap(&right) < 1e-6);
        assert!((left.cover() - 0.5).abs() < 1e-6);
        assert!((left.from_left() - 0.25).abs() < 1e-6 && (right.from_left() - 0.75).abs() < 1e-6);
    }

    #[test]
    fn a_part_lies_on_the_whole() {
        let whole = mask(&["####", "####", "####", "...."]);
        let part = mask(&["....", ".##.", ".##.", "...."]);
        let beside = mask(&["....", "....", "...#", "...#"]);
        assert!(part.lies_on(&whole) && whole.lies_on(&part));
        assert!(!beside.lies_on(&part));
    }

    #[test]
    fn a_counter_runs_off_the_picture_and_a_pack_does_not() {
        let pack = mask(&["......", ".####.", ".####.", ".####.", ".####.", ".####."]);
        let counter = mask(&["######", "##..##", "##..##", "##..##", "##..##", "######"]);
        assert!(counter.runs_off() && !pack.runs_off());
    }

    #[test]
    fn a_thin_bridge_does_not_hold_two_packs_together() {
        let two = mask(&[
            "###..###", "###..###", "########", "###..###", "###..###", "........", "........",
            "........",
        ]);
        let pieces = two.pieces(1);
        assert_eq!(pieces.len(), 2);
        assert!(pieces.iter().all(|piece| piece.cover() < 0.3));
        assert_eq!(two.pieces(0).len(), 1);
    }

    #[test]
    fn what_goes_on_behind_an_edge_is_cut_off() {
        let right = mask(&["....", "..##", "..##", "...."]);
        let inner = Square {
            x: 0.2,
            y: 0.2,
            side: 0.5,
        };
        assert!(right.is_cut_off(inner));
        // The square itself ends there.
        assert!(!right.is_cut_off(Square { x: 0.5, ..inner }));
        assert!(!mask(&["....", ".##.", ".##.", "...."]).is_cut_off(inner));
    }

    #[test]
    fn the_end_of_a_row_is_looked_at_in_full() {
        let row = mask(&[
            "........", "........", "........", "#######.", "#######.", "........", "........",
            "........",
        ]);
        let end = row.end(0.25).unwrap();
        assert!(end.x.min(0.875 - end.x - end.side).abs() < 0.07, "{end:?}");
        assert!((end.y - 0.375).abs() < 0.07, "{end:?}");
    }

    #[test]
    fn surroundings_stay_inside_the_picture() {
        let corner = mask(&["#...", "#...", "....", "...."]);
        let square = corner.surroundings(1.5).unwrap();
        assert_eq!(
            square,
            Square {
                x: 0.0,
                y: 0.0,
                side: 0.75
            }
        );
        let low = mask(&["....", "....", "....", ".#.."]);
        let square = low.surroundings(1.0).unwrap();
        assert!((square.x - 0.25).abs() < 1e-6 && (square.y - 0.75).abs() < 1e-6);
        assert_eq!(mask(&["..", ".."]).surroundings(1.0), None);
    }

    #[test]
    fn doubt_is_the_soft_part() {
        assert!(mask(&["##", "##"]).doubt() < 1e-6);
        let soft = Mask::new(vec![0.9, 0.9, 0.6, 0.1]).unwrap();
        assert!((soft.doubt() - 1.0 / 3.0).abs() < 1e-6);
    }

    #[test]
    fn goes_round_a_box() {
        let points = mask(&["......", ".####.", ".####.", ".####.", ".####.", "......"]).edge();
        assert_eq!(points.len(), 16);
        for [x, y] in points {
            assert!((1.0 / 6.0 - 1e-4..=5.0 / 6.0 + 1e-4).contains(&x));
            assert!((1.0 / 6.0 - 1e-4..=5.0 / 6.0 + 1e-4).contains(&y));
        }
    }

    #[test]
    fn closes_at_the_edge_of_the_picture() {
        assert!(area_of(&["####", "####", "####", "####"]) > 0.95);
    }

    #[test]
    fn keeps_the_larger_of_two_pieces_that_touch_at_a_corner() {
        let both = area_of(&["#....", ".###.", ".###.", ".###.", "....."]);
        let alone = area_of(&[".....", ".###.", ".###.", ".###.", "....."]);
        assert!((both - alone).abs() < 1e-5);
    }

    #[test]
    fn ignores_holes() {
        let holed = area_of(&["#####", "#####", "##.##", "#####", "#####"]);
        let whole = area_of(&["#####", "#####", "#####", "#####", "#####"]);
        assert!((holed - whole).abs() < 1e-5);
    }

    #[test]
    fn the_outline_is_calm_and_keeps_its_size() {
        let wavy = |column: usize, row: usize| {
            let wave = usize::from(row % 6 < 3);
            (8 + wave..32 + wave).contains(&column) && (8..32).contains(&row)
        };
        let pixels = (0..40 * 40).map(|at| f32::from(u8::from(wavy(at % 40, at / 40))));
        let mask = Mask::new(pixels.collect()).unwrap();
        let (edge, outline) = (mask.edge(), mask.outline());
        assert!((area(&outline) / area(&edge) - 1.0).abs() < 0.03);

        let sway = |points: &[Point]| {
            let side = points
                .iter()
                .filter(|[x, y]| *x < 0.3 && (0.35..0.65).contains(y));
            let (low, high) = side.fold((1.0_f32, 0.0_f32), |(low, high), [x, _]| {
                (low.min(*x), high.max(*x))
            });
            high - low
        };
        assert!(sway(&outline) < sway(&edge) / 2.0);
    }

    #[test]
    fn an_empty_picture_has_no_edge() {
        let empty = mask(&["....", "....", "....", "...."]);
        assert!(empty.edge().is_empty() && empty.outline().is_empty());
    }

    #[test]
    fn a_soft_edge_lies_between_pixels() {
        let points = Mask::new(vec![0.75, 0.0, 0.75, 0.0]).unwrap().edge();
        let right = points.iter().map(|[x, _]| *x).fold(0.0, f32::max);
        assert!((right - (0.25 + 0.5 / 3.0)).abs() < 1e-5);
    }

    #[test]
    fn what_hangs_on_by_a_thread_is_trimmed() {
        // A box with a hole in its print, and a patch of counter joined to it by a strip.
        let is_box = |x: usize, y: usize| {
            (10..40).contains(&x) && (20..60).contains(&y) && !(x == 25 && y == 40)
        };
        let is_patch = |x: usize, y: usize| (60..80).contains(&x) && (20..40).contains(&y);
        let is_strip = |x: usize, y: usize| (40..60).contains(&x) && (28..31).contains(&y);
        let drawn = |is_on: &dyn Fn(usize, usize) -> bool| {
            let values = (0..96 * 96).map(|at| if is_on(at % 96, at / 96) { 1.0 } else { 0.0 });
            Mask::new(values.collect()).unwrap()
        };
        let clean = drawn(&is_box);
        let ragged = drawn(&|x, y| is_box(x, y) || is_patch(x, y) || is_strip(x, y));
        assert!(ragged.trimmed(3).overlap(&clean) > 0.99);
        assert!(clean.trimmed(3).overlap(&clean) > 0.99);
    }

    const CORNER: Square = Square {
        x: 0.5,
        y: 0.5,
        side: 0.5,
    };

    #[test]
    fn a_mask_of_a_part_lies_in_that_part() {
        let whole = Mask::new(vec![1.0; 100]).unwrap().placed(CORNER);
        assert!((whole.cover() - 0.25).abs() < 0.001);
        assert_eq!(whole.surroundings(1.0), Some(CORNER));
        let nowhere = Mask::new(vec![0.0; 100]).unwrap().placed(CORNER);
        assert!(nowhere.surroundings(1.0).is_none());
    }

    #[test]
    fn a_part_of_a_part_lies_in_the_whole_square() {
        let inner = CORNER.part(CORNER);
        assert_eq!((inner.x, inner.y, inner.side), (0.75, 0.75, 0.25));
        assert_eq!(CORNER.part(Square::WHOLE), CORNER);
    }

    #[test]
    fn a_square_grows_about_its_middle_and_stays_inside() {
        let grown = CORNER.at_least(0.75);
        assert_eq!((grown.x, grown.y, grown.side), (0.25, 0.25, 0.75));
        let small = Square {
            side: 0.25,
            ..CORNER
        };
        let grown = small.at_least(0.5);
        assert_eq!((grown.x, grown.side), (0.375, 0.5));
        assert_eq!(CORNER.at_least(0.25), CORNER);
    }

    #[test]
    fn squares_overlap_by_the_share_they_have_in_common() {
        assert!((CORNER.overlap(CORNER) - 1.0).abs() < f32::EPSILON);
        assert!((CORNER.overlap(Square::WHOLE) - 0.25).abs() < f32::EPSILON);
        let left = Square { x: 0.0, ..CORNER };
        assert!(left.overlap(CORNER).abs() < f32::EPSILON);
    }
}
