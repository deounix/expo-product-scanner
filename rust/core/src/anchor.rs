use crate::{
    frame::{Frame, Grey, LEVELS},
    mask::{Mask, Point, share_of},
    motion::Motion,
};

/// Settings of the search. Brightness goes from 0 to 255.
#[derive(Clone, Copy, Debug)]
pub struct Following {
    /// One point is kept in every cell of this many pixels a side, from the large picture to the small.
    pub cells: [usize; LEVELS],
    /// Flatter places say nothing about motion.
    pub least_slope: f32,
    pub rounds: usize,
    /// A point whose brightness is off by this much counts half.
    pub tolerance: f32,
    /// At least this much of the change in brightness at a point has to be there still.
    pub least_edge: f32,
    /// With this share of agreeing points there is no need to look any further.
    pub clear_agreement: f32,
    /// With a smaller share of agreeing points the thing is covered, gone or something else.
    pub least_agreement: f32,
    /// With a smaller share of its points still in the picture the thing has left.
    pub least_in_view: f32,
    /// Holds back turning and growing when a thing has little detail to go by.
    pub calm: f32,
    /// How far, in pixels, noise could move it at most.
    pub most_doubt: f32,
}

impl Following {
    pub const DEFAULT: Self = Self {
        cells: [5, 3, 2],
        least_slope: 2.5,
        rounds: 8,
        tolerance: 8.0,
        least_edge: 0.4,
        clear_agreement: 0.85,
        least_agreement: 0.5,
        least_in_view: 0.5,
        calm: 50.0,
        most_doubt: 0.25,
    };
}

const FEWEST_POINTS: usize = 12;
/// How many pixels a point may be off before it counts less.
const STEEP: f32 = 0.7;

const UNKNOWNS: usize = 5;

/// Which of the smaller pictures tells whether anything has changed. The noise is gone from it.
const RESTING_LEVEL: usize = 1;
const RESTING_TOLERANCE: f32 = 10.0;
const RESTING_AGREEMENT: f32 = 0.95;
/// How far from the edge, in shares of the square, a change means that the thing has moved.
const RIM: f32 = 0.025;

struct Detail {
    place: Point,
    value: f32,
    /// What growing, turning, moving right, moving down and more light do to the value.
    pulls: [f32; UNKNOWNS],
}

/// What a thing looked like in one frame, to find it again in later ones.
#[derive(Default)]
pub struct Anchor {
    levels: Vec<Vec<Detail>>,
    /// Places on both sides of its edge, and all over it, and how bright they were.
    rim: Places,
    body: Places,
    centre: Point,
    /// About how far the thing reaches. Makes a turn weigh as much as a shift.
    reach: f32,
}

/// Where the thing went, and how well what is there now looks like it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Found {
    pub motion: Motion,
    pub agreement: f32,
    pub in_view: f32,
    pub doubt: f32,
}

impl Found {
    #[must_use]
    pub fn is_sure(&self, following: &Following) -> bool {
        self.agreement >= following.least_agreement
            && self.in_view >= following.least_in_view
            && self.doubt <= following.most_doubt
    }
}

impl Anchor {
    #[must_use]
    pub fn new(frame: &Frame, mask: &Mask, following: &Following) -> Self {
        let Some((centre, reach)) = mask.middle_and_reach() else {
            return Self::default();
        };
        let levels = frame.levels().zip(following.cells).map(|(grey, cell)| {
            let cells = grey.side() / cell;
            (0..cells * cells)
                .filter_map(|at| {
                    let (row, column) = (at / cells, at % cells);
                    steepest(grey, mask, following.least_slope, cell, [column, row])
                })
                .map(|(place, value, [right, down])| {
                    let (x, y) = (
                        (place[0] - centre[0]) / reach,
                        (place[1] - centre[1]) / reach,
                    );
                    Detail {
                        place,
                        value,
                        pulls: [
                            right * x + down * y,
                            down * x - right * y,
                            right,
                            down,
                            value,
                        ],
                    }
                })
                .collect()
        });
        let (rim, body) = places_of(frame, mask);
        Self {
            levels: levels.collect(),
            rim,
            body,
            centre,
            reach,
        }
    }

    /// Looks for the thing in a later frame, starting where it is expected.
    #[must_use]
    pub fn find(&self, frame: &Frame, expected: Motion, following: &Following) -> Option<Found> {
        // Mostly it is where it was expected. The smaller pictures reach further, and err more often.
        let near = self.search(frame, expected, 1, following);
        if near.is_some_and(|found| found.agreement >= following.clear_agreement) {
            return near;
        }
        let far = self.search(frame, expected, LEVELS, following);
        let agreement = |found: &Option<Found>| found.map_or(0.0, |found| found.agreement);
        if agreement(&far) > agreement(&near) {
            far
        } else {
            near
        }
    }

    /// Whether everything at that place, and right around it, still looks as it did. True of a plain
    /// thing that lies still, which cannot be found by its print.
    #[must_use]
    pub fn is_unchanged(&self, frame: &Frame, motion: &Motion) -> bool {
        let Some(grey) = frame.levels().nth(RESTING_LEVEL) else {
            return false;
        };
        let now = |place: &Point| grey.at(motion.of(*place));
        let all = || self.rim.iter().chain(&self.body);
        let (before, after) = all()
            .filter_map(|(place, was)| Some((was, now(place)?)))
            .fold((0.0, 0.0), |(before, after), (was, now)| {
                (before + was, after + now)
            });
        let light = after / f32::max(before, 1.0);
        let is_alike = |places: &[(Point, f32)]| {
            let same = places.iter().filter(|(place, was)| {
                now(place).is_some_and(|now| (now - was * light).abs() < RESTING_TOLERANCE)
            });
            !places.is_empty()
                && share_of(same.count()) >= RESTING_AGREEMENT * share_of(places.len())
        };
        is_alike(&self.rim) && is_alike(&self.body)
    }

    fn search(
        &self,
        frame: &Frame,
        expected: Motion,
        levels: usize,
        following: &Following,
    ) -> Option<Found> {
        let mut motion = expected;
        let mut light = 1.0;
        let pairs = self.levels.iter().zip(frame.levels()).take(levels);
        for (details, grey) in pairs
            .rev()
            .filter(|(details, _)| details.len() >= FEWEST_POINTS)
        {
            for _ in 0..following.rounds {
                let step = self.step(details, grey, &motion, &mut light, following)?;
                motion = step.back().then(&motion);
                if self.is_short(&step, 0.02 / share_of(grey.side())) {
                    break;
                }
            }
        }
        self.judged(frame, motion, light, following)
    }

    fn is_short(&self, step: &Motion, least: f32) -> bool {
        let rim = [self.centre[0] + self.reach, self.centre[1]];
        [self.centre, rim].into_iter().all(|place| {
            let [x, y] = step.of(place);
            (x - place[0]).hypot(y - place[1]) < least
        })
    }

    /// One step of the way, as a motion of the anchor picture.
    fn step(
        &self,
        details: &[Detail],
        grey: &Grey,
        motion: &Motion,
        light: &mut f32,
        following: &Following,
    ) -> Option<Motion> {
        let mut sums = Sums::default();
        for detail in details {
            let Some(now) = grey.at(motion.of(detail.place)) else {
                continue;
            };
            let off = now - detail.value * *light;
            let share = off / detail.allowed(following);
            sums.add(&detail.pulls, off, 1.0 / (1.0 + share * share));
        }
        let calm = following.calm * sums.weight;
        let [growth, turn, right, down, more] = sums.solved([calm, calm, 0.01, 0.01, 0.01])?;
        *light = (*light + more).clamp(0.6, 1.6);
        let pixel = 1.0 / share_of(grey.side());
        let shift = [right * pixel, down * pixel];
        let (growth, turn) = (growth * pixel / self.reach, turn * pixel / self.reach);
        Some(Motion::small(growth, turn, shift, self.centre))
    }

    fn judged(
        &self,
        frame: &Frame,
        motion: Motion,
        light: f32,
        following: &Following,
    ) -> Option<Found> {
        let (details, grey) = self
            .levels
            .iter()
            .zip(frame.levels())
            .find(|(details, _)| details.len() >= FEWEST_POINTS)?;
        let (mut seen, mut agreeing) = (0, 0);
        let mut slopes = [0.0_f32; 3];
        for detail in details {
            let Some(now) = grey.at(motion.of(detail.place)) else {
                continue;
            };
            seen += 1;
            let [_, _, right, down, ..] = detail.pulls;
            let is_edge = detail.edge(grey, &motion) >= following.least_edge * light;
            if is_edge && (now - detail.value * light).abs() < detail.allowed(following) {
                agreeing += 1;
                slopes = [
                    slopes[0] + right * right,
                    slopes[1] + down * down,
                    slopes[2] + right * down,
                ];
            }
        }
        let [xx, yy, xy] = slopes;
        let weakest = (xx + yy - ((xx - yy).powi(2) + 4.0 * xy * xy).sqrt()) / 2.0;
        Some(Found {
            motion,
            agreement: share_of(agreeing) / share_of(seen.max(1)),
            in_view: share_of(seen) / share_of(details.len()),
            doubt: following.tolerance / weakest.max(f32::EPSILON).sqrt(),
        })
    }
}

type Places = Vec<(Point, f32)>;

/// Those within [`RIM`] of the edge, and the rest of the inside.
fn places_of(frame: &Frame, mask: &Mask) -> (Places, Places) {
    let Some(grey) = frame.levels().nth(RESTING_LEVEL) else {
        return (Vec::new(), Vec::new());
    };
    let side = grey.side();
    let share = |at: usize| (share_of(at) + 0.5) / share_of(side);
    let is_near_edge = |[x, y]: Point| {
        let around = [[-RIM, 0.0], [RIM, 0.0], [0.0, -RIM], [0.0, RIM]];
        let mut inside = around.map(|[right, down]| mask.holds([x + right, y + down]));
        inside.sort_unstable();
        inside.first() != inside.last()
    };
    // Nothing can be read halfway between the outermost pixels and what is beyond them.
    let within = 1..side - 1;
    within
        .clone()
        .flat_map(|row| within.clone().map(move |column| (column, row)))
        .map(|(column, row)| ([share(column), share(row)], grey.get(column, row)))
        .filter(|(place, _)| mask.holds(*place) || is_near_edge(*place))
        .partition(|(place, _)| is_near_edge(*place))
}

fn steepest(
    grey: &Grey,
    mask: &Mask,
    least_slope: f32,
    cell: usize,
    [column, row]: [usize; 2],
) -> Option<(Point, f32, Point)> {
    let last = grey.side() - 2;
    let along = |at: usize| (at * cell).max(1)..((at + 1) * cell).min(last + 1);
    let size = share_of(grey.side());
    along(row)
        .flat_map(|row| along(column).map(move |column| (column, row)))
        .map(|(column, row)| ((column, row), grey.slope(column, row)))
        .filter(|(_, [right, down])| right.hypot(*down) >= least_slope)
        .max_by(|(_, a), (_, b)| a[0].hypot(a[1]).total_cmp(&b[0].hypot(b[1])))
        .map(|((column, row), slope)| {
            let place = [
                (share_of(column) + 0.5) / size,
                (share_of(row) + 0.5) / size,
            ];
            (place, grey.get(column, row), slope)
        })
        .filter(|(place, ..)| mask.holds(*place))
}

impl Detail {
    /// On a steep edge a small part of a pixel is already a large difference.
    fn allowed(&self, following: &Following) -> f32 {
        let [_, _, right, down, ..] = self.pulls;
        following.tolerance + STEEP * right.hypot(down)
    }

    /// How much of the change in brightness that made this place stand out is still there.
    fn edge(&self, grey: &Grey, motion: &Motion) -> f32 {
        let [_, _, right, down, ..] = self.pulls;
        let slope = right.hypot(down);
        let pixel = 1.0 / slope / share_of(grey.side());
        let [x, y] = self.place;
        let beside = |way: f32| {
            let place = [x + right * pixel * way, y + down * pixel * way];
            grey.at(motion.of(place))
        };
        let change = beside(1.0).zip(beside(-1.0));
        change.map_or(0.0, |(up, down)| (up - down) / (2.0 * slope))
    }
}

/// Weighted least squares.
#[derive(Default)]
struct Sums {
    pairs: [[f32; UNKNOWNS]; UNKNOWNS],
    offs: [f32; UNKNOWNS],
    weight: f32,
}

impl Sums {
    fn add(&mut self, pulls: &[f32; UNKNOWNS], off: f32, weight: f32) {
        self.weight += weight;
        for ((row, sum), pull) in self.pairs.iter_mut().zip(&mut self.offs).zip(pulls) {
            let pull = pull * weight;
            *sum += pull * off;
            for (cell, other) in row.iter_mut().zip(pulls) {
                *cell += pull * other;
            }
        }
    }

    /// `None` when the points cannot tell.
    fn solved(self, calm: [f32; UNKNOWNS]) -> Option<[f32; UNKNOWNS]> {
        let mut rows: Vec<Vec<f32>> = self
            .pairs
            .iter()
            .zip(self.offs)
            .zip(calm)
            .enumerate()
            .map(|(at, ((pairs, off), calm))| {
                let mut row = pairs.to_vec();
                if let Some(own) = row.get_mut(at) {
                    *own += calm;
                }
                row.push(off);
                row
            })
            .collect();
        for at in 0..UNKNOWNS {
            let (above, below) = rows.split_at_mut(at + 1);
            let pivot = above.last()?;
            let lead = *pivot.get(at)?;
            if lead < 1e-3 {
                return None;
            }
            for row in below {
                let share = row.get(at)? / lead;
                for (value, above) in row.iter_mut().zip(pivot).skip(at) {
                    *value -= share * above;
                }
            }
        }
        let mut solved = [0.0; UNKNOWNS];
        for (at, row) in rows.iter().enumerate().rev() {
            let known: f32 = row
                .iter()
                .zip(&solved)
                .skip(at + 1)
                .map(|(a, b)| a * b)
                .sum();
            let value = (row.last()? - known) / row.get(at)?;
            *solved.get_mut(at)? = value;
        }
        Some(solved)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SIDE: usize = 126;

    /// A printed box, or a plain one, on a striped counter.
    fn frame([left, top]: Point, is_printed: bool, light: f32) -> Frame {
        let pixels: Vec<u8> = (0..SIDE * SIDE)
            .map(|at| {
                let (x, y) = (share_of(at % SIDE), share_of(at / SIDE));
                let (own_x, own_y) = (x - left, y - top);
                // An edge in a camera picture is about two pixels wide.
                let within = |at: f32, long: f32| (at.min(long - at) / 2.0 + 0.5).clamp(0.0, 1.0);
                let print = if is_printed { 50.0 } else { 0.0 };
                let inside = 160.0 + print * (own_x * 0.5).sin() * (own_y * 0.37).cos();
                let outside = 70.0 + 12.0 * (x * 0.6).sin();
                let share = within(own_x, 44.0) * within(own_y, 56.0);
                let value = outside + (inside - outside) * share;
                #[expect(
                    clippy::cast_possible_truncation,
                    clippy::cast_sign_loss,
                    reason = "0 to 255"
                )]
                let value = (value * light) as u8;
                value
            })
            .collect();
        Frame::new(&pixels).unwrap()
    }

    fn mask([left, top]: Point) -> Mask {
        let share = share_of(SIDE) / 96.0;
        let is_inside = |at: usize| {
            let (x, y) = (share_of(at % 96) * share, share_of(at / 96) * share);
            (left..left + 44.0).contains(&x) && (top..top + 56.0).contains(&y)
        };
        let values = (0..96 * 96).map(|at| if is_inside(at) { 1.0 } else { 0.0 });
        Mask::new(values.collect()).unwrap()
    }

    fn find(later: &Frame, is_printed: bool) -> Option<Found> {
        let start = [30.0, 25.0];
        let settings = Following::DEFAULT;
        let anchor = Anchor::new(&frame(start, is_printed, 1.0), &mask(start), &settings);
        anchor.find(later, Motion::NONE, &settings)
    }

    #[test]
    fn finds_a_printed_and_a_plain_box_again() {
        // Without print there is only the outline to go by, and it reaches less far.
        for (is_printed, right, up) in [(true, 3.0, 2.0), (false, 1.0, 1.0)] {
            let later = frame([30.0 + right, 25.0 - up], is_printed, 0.93);
            let found = find(&later, is_printed).unwrap();
            let [x, y] = found
                .motion
                .of([0.4, 0.4])
                .map(|v| (v - 0.4) * share_of(SIDE));
            assert!((x - right).abs() < 0.3 && (y + up).abs() < 0.3, "{x} {y}");
            assert!(found.is_sure(&Following::DEFAULT));
        }
    }

    #[test]
    fn an_empty_counter_is_not_the_box() {
        let gone = find(&frame([-200.0, 0.0], true, 1.0), true);
        assert!(gone.is_none_or(|found| !found.is_sure(&Following::DEFAULT)));
    }

    #[test]
    fn another_box_in_its_place_is_not_the_box() {
        let other = find(&frame([30.0, 25.0], false, 1.0), true);
        assert!(other.is_none_or(|found| !found.is_sure(&Following::DEFAULT)));
    }

    #[test]
    fn a_picture_without_detail_gives_nothing_to_go_by() {
        let flat = Frame::new(&[90; SIDE * SIDE]).unwrap();
        let anchor = Anchor::new(&flat, &mask([30.0, 25.0]), &Following::DEFAULT);
        assert_eq!(anchor.find(&flat, Motion::NONE, &Following::DEFAULT), None);
    }
}
