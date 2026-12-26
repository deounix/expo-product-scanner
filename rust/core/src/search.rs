use std::collections::VecDeque;

use crate::{Mask, Square};

/// A thing wider or higher than this share of the square gains nothing from a closer look.
const LARGEST: f32 = 0.75;

/// Fewer pixels than this tell the model nothing.
pub const LEAST: f32 = 0.15;

/// How much of its surroundings a closer look takes in: the model wants to see some of the counter.
const ROOM_AROUND: f32 = 1.15;

/// A second closer look has to go in by at least this much to be worth it.
const LARGEST_PART: f32 = 0.6;

/// People hold the phone over the thing, so it is often here when nothing is outlined. The first
/// number is the likeness an outlined thing needs to be looked at sooner.
const MIDDLE: [(f32, Square); 2] = [(0.45, middle(0.55)), (0.4, middle(0.34))];

/// Two parts of the square that overlap more than this need not both be looked at.
const SAME_PART: f32 = 0.6;
const PARTS_REMEMBERED: usize = 4;

/// Of what lies beside a known pack, less than this share of a pack is only its edge or a shadow.
const LEAST_LEFT: f32 = 0.35;

/// Anything smaller than this share of the square is not looked for beside a product.
const LEAST_COVER: f32 = 0.006;

/// Something this much longer than the known packs is likely two of them.
const MORE_THAN_ONE: f32 = 1.4;

/// A part of the square to look at next, and why.
#[derive(Clone, Debug)]
pub struct CloseUp {
    pub square: Square,
    /// What the last look around outlined there.
    pub outline: Option<Mask>,
    /// The product this look is to find again.
    pub product_id: Option<String>,
    /// It lies in the part that the last look was at.
    pub is_second: bool,
}

/// Goes through the parts of the square that may hold a product.
#[derive(Debug, Default)]
pub struct Search {
    /// The last one at the back.
    looked_at: VecDeque<Square>,
}

impl CloseUp {
    pub fn at(square: Square) -> Self {
        Self {
            square,
            outline: None,
            product_id: None,
            is_second: false,
        }
    }

    /// `None` when the thing is large enough as it is.
    pub fn of(mask: &Mask) -> Option<Self> {
        let square = around(mask).filter(|square| square.side < LARGEST)?;
        Some(Self {
            outline: Some(mask.clone()),
            ..Self::at(square)
        })
    }

    /// The largest thing that this look found but could not name, unless it was the second already.
    pub fn deeper<'a>(&self, masks: impl Iterator<Item = &'a Mask>) -> Option<Self> {
        if self.is_second {
            return None;
        }
        let parts = masks.filter(|mask| !mask.runs_off()).filter_map(|mask| {
            let part = mask.surroundings(ROOM_AROUND)?;
            (part.side < LARGEST_PART).then_some((mask.cover(), part))
        });
        let (_, part) = parts.max_by(|(a, _), (b, _)| a.total_cmp(b))?;
        Some(Self {
            product_id: self.product_id.clone(),
            is_second: true,
            ..Self::at(self.square.part(part).at_least(LEAST))
        })
    }
}

impl Search {
    /// Of the parts not looked at for longest, the one with the highest number.
    pub fn choose(&mut self, mut parts: Vec<(f32, CloseUp)>) -> Option<CloseUp> {
        parts.sort_by(|(a, _), (b, _)| b.total_cmp(a));
        let (_, chosen) = parts
            .into_iter()
            .min_by_key(|(_, part)| self.last_look_at(part.square))?;
        self.remember(chosen.square);
        Some(chosen)
    }

    /// Takes note of a part that is looked at without a choice between others.
    pub fn remember(&mut self, square: Square) {
        self.looked_at
            .retain(|known| known.overlap(square) <= SAME_PART);
        self.looked_at.push_back(square);
        if self.looked_at.len() > PARTS_REMEMBERED {
            self.looked_at.pop_front();
        }
    }

    pub fn remembers(&self, square: Square) -> bool {
        self.last_look_at(square).is_some()
    }

    pub fn was_just_at(&self, square: Square) -> bool {
        let last = self.looked_at.back();
        last.is_some_and(|last| last.overlap(square) > SAME_PART)
    }

    fn last_look_at(&self, square: Square) -> Option<usize> {
        self.looked_at
            .iter()
            .position(|known| known.overlap(square) > SAME_PART)
    }
}

/// Where to look when no outline helps.
pub fn in_the_middle() -> impl Iterator<Item = (f32, CloseUp)> {
    MIDDLE
        .iter()
        .map(|(rank, square)| (*rank, CloseUp::at(*square)))
}

/// Parts that show what lies in `rest`, beside packs that are known. What takes up more room than one
/// of those is gone through from its ends.
pub fn parts_of(rest: &Mask, known: &[&Mask]) -> Vec<CloseUp> {
    let whole = || known.iter().filter(|mask| mask.cover() >= LEAST_COVER);
    let sizes = whole().filter_map(|mask| Some(mask.surroundings(1.0)?.side));
    let usual = sizes.fold(0.0, f32::max);
    let smallest = whole().map(|mask| mask.cover()).reduce(f32::min);
    let least = smallest.map_or(LEAST_COVER, |cover| (cover * LEAST_LEFT).max(LEAST_COVER));
    let pieces = rest.pieces(1).into_iter();
    let mut pieces: Vec<Mask> = pieces
        .filter(|piece| piece.cover() >= least && !piece.runs_off())
        .collect();
    pieces.sort_by(|a, b| b.cover().total_cmp(&a.cover()));
    let part_of = |piece: &Mask| {
        let around = piece.surroundings(1.0)?;
        let square = if usual > 0.0 && around.side > usual * MORE_THAN_ONE {
            piece.end((usual * ROOM_AROUND).min(1.0))?
        } else {
            around.at_least((around.side.max(usual) * ROOM_AROUND).min(1.0))
        };
        (square.side < LARGEST).then(|| CloseUp {
            outline: Some(piece.clone()),
            ..CloseUp::at(square.at_least(LEAST))
        })
    };
    pieces.iter().filter_map(part_of).collect()
}

fn around(mask: &Mask) -> Option<Square> {
    Some(mask.surroundings(ROOM_AROUND)?.at_least(LEAST))
}

const fn middle(side: f32) -> Square {
    Square {
        x: (1.0 - side) / 2.0,
        y: (1.0 - side) / 2.0,
        side,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SIDE: usize = 20;

    fn mask(columns: std::ops::Range<usize>, rows: std::ops::Range<usize>) -> Mask {
        let is_on = |at: usize| columns.contains(&(at % SIDE)) && rows.contains(&(at / SIDE));
        let values = (0..SIDE * SIDE).map(|at| if is_on(at) { 1.0 } else { 0.0 });
        Mask::new(values.collect()).unwrap()
    }

    #[test]
    fn a_large_thing_gets_no_closer_look() {
        assert!(CloseUp::of(&mask(2..16, 2..8)).is_none());
        let small = CloseUp::of(&mask(2..8, 2..8)).unwrap().square;
        assert!((small.side - 0.345).abs() < 0.001);
    }

    #[test]
    fn a_tiny_thing_at_the_edge_is_seen_with_enough_pixels() {
        let tiny = CloseUp::of(&mask(19..20, 0..1)).unwrap().square;
        assert!((tiny.side - LEAST).abs() < 0.001);
        assert!((tiny.x - (1.0 - LEAST)).abs() < 0.001 && tiny.y.abs() < 0.001);
    }

    #[test]
    fn a_second_look_goes_into_the_first_and_there_is_no_third() {
        let first = CloseUp::at(middle(0.5));
        let small = mask(0..5, 0..5);
        let second = first.deeper([&small].into_iter()).unwrap();
        let square = second.square;
        assert!((square.x - 0.25).abs() < 0.005 && (square.side - LEAST).abs() < 0.001);
        assert!(second.deeper([&small].into_iter()).is_none());
        assert!(first.deeper([&mask(0..20, 0..20)].into_iter()).is_none());
    }

    #[test]
    fn the_part_not_looked_at_for_longest_comes_first() {
        let mut search = Search::default();
        let left = CloseUp::of(&mask(0..6, 0..6)).unwrap();
        let mut look = || {
            let parts = in_the_middle().chain([(0.6, left.clone())]);
            search.choose(parts.collect()).unwrap().square
        };
        let [(_, wide), (_, narrow)] = MIDDLE;
        let expected = [left.square, wide, narrow, left.square];
        assert_eq!([look(), look(), look(), look()], expected);
        assert!(search.was_just_at(left.square) && !search.was_just_at(wide));
    }
}
