use crate::mask::{Point, share_of};

/// Every light has as many points as the next one, so that one shape can turn into another.
pub const OUTLINE_POINTS: usize = 144;

/// Points at equal distances along a closed line.
#[must_use]
pub fn evenly(line: &[Point], spacing: f32) -> Vec<Point> {
    let mut points = Vec::new();
    let mut due = 0.0;
    for ([x, y], [next_x, next_y]) in line.iter().zip(line.iter().cycle().skip(1)) {
        let length = (next_x - x).hypot(next_y - y);
        while due < length {
            let share = due / length;
            points.push([x + (next_x - x) * share, y + (next_y - y) * share]);
            due += spacing;
        }
        due -= length;
    }
    points
}

/// The same closed line in [`OUTLINE_POINTS`] equal steps, the first one straight above its middle.
/// `None` when there is no line to speak of.
#[must_use]
pub fn in_equal_steps(line: &[Point]) -> Option<Vec<Point>> {
    let line = from_the_top(line)?;
    let around = line.iter().zip(line.iter().cycle().skip(1));
    let length: f32 = around
        .map(|([x, y], [next_x, next_y])| (next_x - x).hypot(next_y - y))
        .sum();
    if length < f32::EPSILON {
        return None;
    }
    let mut points = evenly(&line, length / share_of(OUTLINE_POINTS));
    // Rounding can add or lose the very last one.
    points.resize(OUTLINE_POINTS, *line.first()?);
    Some(points)
}

/// How long a closed line is.
#[must_use]
pub fn length(line: &[Point]) -> f32 {
    let around = line.iter().zip(line.iter().cycle().skip(1));
    around
        .map(|([x, y], [next_x, next_y])| (next_x - x).hypot(next_y - y))
        .sum()
}

/// How much longer a closed line is than a string pulled tight around it. 1 when it never bends inwards.
#[must_use]
pub fn raggedness(line: &[Point]) -> f32 {
    length(line) / length(&hull(line)).max(f32::EPSILON)
}

/// The corners of a string pulled tight around these points.
fn hull(points: &[Point]) -> Vec<Point> {
    let mut points = points.to_vec();
    points.sort_by(|a, b| a[0].total_cmp(&b[0]).then(a[1].total_cmp(&b[1])));
    let mut half = side_of_hull(points.iter());
    half.extend(side_of_hull(points.iter().rev()));
    half
}

/// From the first of these points to the one before the last, always turning the same way.
fn side_of_hull<'a>(points: impl Iterator<Item = &'a Point>) -> Vec<Point> {
    let mut side: Vec<Point> = Vec::new();
    for [x, y] in points {
        while let [.., [x0, y0], [x1, y1]] = side.as_slice() {
            if (x1 - x0) * (y - y0) - (y1 - y0) * (x - x0) > 0.0 {
                break;
            }
            side.pop();
        }
        side.push([*x, *y]);
    }
    side.pop();
    side
}

/// How many points to either side a point is lined up with, if they lie on one smooth curve.
const REACHES: [usize; 5] = [16, 11, 7, 4, 2];

/// A closed line of points in equal steps, without its small waves. `slack` is how large those are at
/// most. Where the line bends more, a point goes by fewer of its neighbours, so corners stay.
#[must_use]
pub fn steadied(line: &[Point], slack: f32) -> Vec<Point> {
    let most = REACHES.into_iter().max().unwrap_or(0);
    if line.len() <= 2 * most {
        return line.to_vec();
    }
    let round = line.iter().cycle().skip(line.len() - most);
    let round: Vec<Point> = round.take(line.len() + 2 * most).copied().collect();
    let on_curve = |near: &[Point]| {
        REACHES.into_iter().find_map(|reach| {
            let near = near.get(most - reach..=most + reach)?;
            middle_of_curve(near, slack)
        })
    };
    let near = round.windows(2 * most + 1);
    near.zip(line)
        .map(|(near, point)| on_curve(near).unwrap_or(*point))
        .collect()
}

/// Where the parabola that fits these points best has its middle. `None` when one of them is too far
/// from it.
fn middle_of_curve(points: &[Point], slack: f32) -> Option<Point> {
    let count = share_of(points.len());
    let half = (count - 1.0) / 2.0;
    let steps = || (0..points.len()).map(|at| share_of(at) - half);
    let (squares, fourths) = steps().fold((0.0, 0.0), |(squares, fourths), t| {
        (squares + t * t, fourths + t.powi(4))
    });
    let fit = |axis: fn(&Point) -> f32| {
        let (mut sum, mut slope, mut bend) = (0.0, 0.0, 0.0);
        for (t, v) in steps().zip(points.iter().map(axis)) {
            sum += v;
            slope += t * v;
            bend += t * t * v;
        }
        let bend = (count * bend - squares * sum) / (count * fourths - squares * squares);
        [(sum - bend * squares) / count, slope / squares, bend]
    };
    let (across, down) = (fit(|p| p[0]), fit(|p| p[1]));
    let at = |[middle, slope, bend]: [f32; 3], t: f32| middle + t * (slope + t * bend);
    let mut off = steps()
        .zip(points)
        .map(|(t, [x, y])| (at(across, t) - x).hypot(at(down, t) - y));
    off.all(|off| off <= slack).then_some([across[0], down[0]])
}

/// Starts where the line crosses the middle for the last time on the way up.
fn from_the_top(line: &[Point]) -> Option<Vec<Point>> {
    let (left, right) = line
        .iter()
        .fold((f32::MAX, f32::MIN), |(left, right), [x, _]| {
            (left.min(*x), right.max(*x))
        });
    let middle = f32::midpoint(left, right);
    let around = line.iter().zip(line.iter().cycle().skip(1)).enumerate();
    let (after, top) = around
        .filter(|(_, ([x, _], [next, _]))| (*x < middle) != (*next < middle))
        .map(|(at, ([x, y], [next_x, next_y]))| {
            let share = (middle - x) / (next_x - x);
            (at, [middle, y + (next_y - y) * share])
        })
        .min_by(|(_, a), (_, b)| a[1].total_cmp(&b[1]))?;
    let mut turned = vec![top];
    turned.extend(line.iter().cycle().skip(after + 1).take(line.len()));
    Some(turned)
}

/// The way out at every point of a line that runs anticlockwise on screen, as those of a mask do.
#[must_use]
pub fn outward(line: &[Point]) -> Vec<Point> {
    let count = line.len();
    let around = |skip: usize| line.iter().cycle().skip(count + skip - 2).take(count);
    around(0)
        .zip(around(4))
        .map(|([x, y], [next_x, next_y])| {
            let (along, down) = (next_x - x, next_y - y);
            let length = along.hypot(down).max(f32::EPSILON);
            [-down / length, along / length]
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Mask;

    fn box_edge() -> Vec<Point> {
        let is_on = |at: usize| (4..12).contains(&(at % 16)) && (2..14).contains(&(at / 16));
        let pixels = (0..256).map(|at| if is_on(at) { 1.0 } else { 0.0 });
        Mask::new(pixels.collect()).unwrap().edge()
    }

    #[test]
    fn every_outline_has_as_many_steps_and_starts_at_the_top() {
        let line = in_equal_steps(&box_edge()).unwrap();
        assert_eq!(line.len(), OUTLINE_POINTS);
        let [x, y] = line[0];
        assert!(
            (x - 0.5).abs() < 1e-4 && (y - 0.125).abs() < 1e-4,
            "{x} {y}"
        );
        let steps = line.iter().zip(line.iter().cycle().skip(1));
        let steps: Vec<f32> = steps
            .map(|(a, b)| (a[0] - b[0]).hypot(a[1] - b[1]))
            .collect();
        let longest = steps.iter().copied().fold(0.0, f32::max);
        assert!(longest < 1.02 * 2.5 / share_of(OUTLINE_POINTS), "{longest}");
    }

    #[test]
    fn a_dot_is_no_outline() {
        assert_eq!(in_equal_steps(&[]), None);
        assert_eq!(in_equal_steps(&[[0.5, 0.5]; 3]), None);
    }

    #[test]
    fn outward_points_away_from_the_middle() {
        let line = in_equal_steps(&box_edge()).unwrap();
        for ([x, y], [right, down]) in line.iter().zip(outward(&line)) {
            assert!((x - 0.5) * right + (y - 0.5) * down > 0.0);
        }
    }

    #[test]
    fn only_a_line_that_bends_inwards_is_ragged() {
        assert!(raggedness(&box_edge()) < 1.01);
        let comb = [
            [0.0, 0.0],
            [0.0, 1.0],
            [0.2, 1.0],
            [0.2, 0.2],
            [0.8, 0.2],
            [0.8, 1.0],
            [1.0, 1.0],
            [1.0, 0.0],
        ];
        assert!((raggedness(&comb) - 1.4).abs() < 1e-4);
    }

    #[test]
    fn waves_go_and_corners_stay() {
        let straight = evenly(&[[0.2, 0.2], [0.2, 0.8], [0.8, 0.8], [0.8, 0.2]], 0.005);
        let wavy: Vec<Point> = straight
            .iter()
            .enumerate()
            .map(|(at, [x, y])| {
                let off = 0.003 * (share_of(at) * 0.9).sin();
                [x + off, y + off]
            })
            .collect();
        let steady = steadied(&wavy, 0.005);
        let off = |line: &[Point], at: usize| {
            let ([x, y], [to_x, to_y]) = (line[at], straight[at]);
            (x - to_x).hypot(y - to_y)
        };
        let worst = |line: &[Point], places: std::ops::Range<usize>| {
            places.map(|at| off(line, at)).fold(0.0, f32::max)
        };
        assert!(worst(&wavy, 40..80) > 0.004 && worst(&steady, 40..80) < 0.0015);
        assert!(worst(&steady, 0..straight.len()) < 0.006);
        assert_eq!(steadied(&straight[..20], 0.005), straight[..20]);
    }
}
