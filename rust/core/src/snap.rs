use crate::{
    camera::Picture,
    mask::{Point, calmed, share_of, whole},
    outline::evenly,
};

const LEAST_POINTS: usize = 12;

/// How the edge is searched for. Lengths are shares of the square.
#[derive(Clone, Copy, Debug)]
pub struct Search {
    /// Distance between two points of the line that is moved.
    pub spacing: f32,
    /// How far a point may move to either side.
    pub reach: f32,
    pub step: f32,
    /// Cost of moving all the way out to `reach`.
    pub stay: f32,
    /// Cost of moving one step more or less than the neighbour, squared.
    pub bend: f32,
    /// A colour change of this size counts in full.
    pub clear: f32,
}

impl Search {
    pub const DEFAULT: Self = Self {
        spacing: 0.005,
        reach: 0.024,
        step: 0.003,
        stay: 0.8,
        bend: 0.05,
        clear: 0.2,
    };
}

/// Moves a rough outline onto the edge that shows in the picture. Where none shows, it stays.
#[must_use]
pub fn snapped(outline: &[Point], picture: &Picture, search: &Search) -> Vec<Point> {
    let points = evenly(outline, search.spacing);
    if points.len() < LEAST_POINTS {
        return outline.to_vec();
    }
    let normals = normals(&points);
    let half = whole((search.reach / search.step).round());
    let changes = changes(&points, &normals, picture, search, half);
    let costs = costs(&changes, search, half);
    let moves = cheapest(&costs, search.bend);
    let steps = moves
        .iter()
        .zip(&costs)
        .map(|(at, costs)| share_of(*at) + between(costs, *at) - share_of(half));
    let line: Vec<Point> = points
        .iter()
        .zip(&normals)
        .zip(steps)
        .map(|(([x, y], [across, down]), steps)| {
            let far = steps * search.step;
            [x + across * far, y + down * far].map(|v| v.clamp(0.0, 1.0))
        })
        .collect();
    calmed(&line, 1)
}

/// Straight across the line, all to the same side of it.
fn normals(points: &[Point]) -> Vec<Point> {
    let count = points.len();
    let around = |skip: usize| points.iter().cycle().skip(count + skip - 2).take(count);
    around(0)
        .zip(around(4))
        .map(|([x, y], [next_x, next_y])| {
            let (along, down) = (next_x - x, next_y - y);
            let length = along.hypot(down).max(f32::EPSILON);
            [down / length, -along / length]
        })
        .collect()
}

/// How much the colour changes across the line, for every point and every step it may take.
fn changes(
    points: &[Point],
    normals: &[Point],
    picture: &Picture,
    search: &Search,
    half: usize,
) -> Vec<Vec<f32>> {
    const WIDE: usize = 2;
    let count = 2 * half + 1;
    points
        .iter()
        .zip(normals)
        .map(|([x, y], [across, down])| {
            // Half a step off, so an edge between two samples belongs to the step between them.
            let samples: Vec<[f32; 3]> = (0..count + 2 * WIDE - 1)
                .map(|at| {
                    let far = (share_of(at) - share_of(half + WIDE) + 0.5) * search.step;
                    picture.at([x + across * far, y + down * far])
                })
                .collect();
            samples
                .windows(2 * WIDE)
                .map(|near| {
                    let (before, after) = near.split_at(WIDE);
                    let sum = |side: &[[f32; 3]], channel: usize| -> f32 {
                        side.iter().filter_map(|colour| colour.get(channel)).sum()
                    };
                    let square = |channel| (sum(before, channel) - sum(after, channel)).powi(2);
                    (square(0) + square(1) + square(2)).sqrt() / share_of(WIDE)
                })
                .collect()
        })
        .collect()
}

fn costs(changes: &[Vec<f32>], search: &Search, half: usize) -> Vec<Vec<f32>> {
    let edge = share_of(half);
    let length = changes.len();
    (0..length)
        .map(|at| {
            (0..=2 * half)
                .map(|step| {
                    let change: f32 = (0..3)
                        .filter_map(|near| {
                            changes.get((at + length + near - 1) % length)?.get(step)
                        })
                        .sum::<f32>()
                        / 3.0;
                    let away = (share_of(step) - edge) / edge;
                    search.stay * away * away - (change / search.clear).min(1.0)
                })
                .collect()
        })
        .collect()
}

/// The cheapest way round, where a point can only move about as far as its neighbours.
fn cheapest(costs: &[Vec<f32>], bend: f32) -> Vec<usize> {
    const MOST: usize = 3;
    let count = costs.first().map_or(0, Vec::len);
    let mut total = vec![0.0_f32; count];
    // Twice round, so the start is no different from the rest.
    let ways: Vec<Vec<usize>> = costs
        .iter()
        .chain(costs)
        .map(|costs| {
            let (next, way): (Vec<f32>, Vec<usize>) = costs
                .iter()
                .enumerate()
                .map(|(step, cost)| {
                    let from = step.saturating_sub(MOST)..(step + MOST + 1).min(count);
                    let best = from
                        .filter_map(|before| {
                            let turn = share_of(before.abs_diff(step));
                            Some((total.get(before)? + bend * turn * turn, before))
                        })
                        .min_by(|a, b| a.0.total_cmp(&b.0));
                    let (least, before) = best.unwrap_or((0.0, step));
                    (least + cost, before)
                })
                .unzip();
            total = next;
            way
        })
        .collect();
    let end = total.iter().enumerate().min_by(|a, b| a.1.total_cmp(b.1));
    let mut step = end.map_or(0, |(step, _)| step);
    let mut steps: Vec<usize> = ways
        .iter()
        .rev()
        .map(|way| {
            let before = way.get(step).copied().unwrap_or(0);
            std::mem::replace(&mut step, before)
        })
        .collect();
    steps.reverse();
    // The middle of the two rounds is the part that knows both what came before and what comes after.
    let quarter = costs.len() / 2;
    let mut round: Vec<usize> = steps.into_iter().skip(quarter).take(costs.len()).collect();
    round.rotate_right(quarter);
    round
}

/// How far the lowest cost lies from a step, judged by its neighbours.
fn between(costs: &[f32], at: usize) -> f32 {
    let near = |step: Option<usize>| step.and_then(|step| costs.get(step)).copied();
    let (Some(before), Some(here), Some(after)) =
        (near(at.checked_sub(1)), near(Some(at)), near(Some(at + 1)))
    else {
        return 0.0;
    };
    let curve = before - 2.0 * here + after;
    if curve < 1e-6 {
        return 0.0;
    }
    ((before - after) / (2.0 * curve)).clamp(-0.5, 0.5)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SIDE: usize = 96;

    fn square(from: f32, to: f32) -> Vec<Point> {
        evenly(&[[from, from], [to, from], [to, to], [from, to]], 0.01)
    }

    fn picture(inside: u8, outside: u8) -> Picture {
        let own = |at: usize| (24..72).contains(&(at % SIDE)) && (24..72).contains(&(at / SIDE));
        let grey: Vec<u8> = (0..SIDE * SIDE)
            .map(|at| if own(at) { inside } else { outside })
            .collect();
        let none = vec![128; SIDE * SIDE];
        Picture::new([&grey, &none, &none]).unwrap()
    }

    fn off(line: &[Point]) -> f32 {
        let edge = |[x, y]: &Point| ((x - 0.5).abs().max((y - 0.5).abs()) - 0.25).abs();
        line.iter().map(edge).sum::<f32>() / share_of(line.len())
    }

    #[test]
    fn finds_the_edge_from_inside_and_outside() {
        for rough in [square(0.264, 0.736), square(0.238, 0.762)] {
            let line = snapped(&rough, &picture(200, 60), &Search::DEFAULT);
            assert!(
                off(&line) < off(&rough) * 0.4,
                "{} {}",
                off(&rough),
                off(&line)
            );
        }
    }

    #[test]
    fn stays_where_nothing_shows() {
        let rough = square(0.26, 0.74);
        let line = snapped(&rough, &picture(90, 90), &Search::DEFAULT);
        assert!((off(&line) - off(&rough)).abs() < 0.001);
    }

    #[test]
    fn an_edge_out_of_reach_is_ignored() {
        let rough = square(0.29, 0.71);
        let line = snapped(&rough, &picture(200, 60), &Search::DEFAULT);
        assert!((off(&line) - off(&rough)).abs() < 0.003);
    }

    #[test]
    fn too_short_a_line_is_left_alone() {
        let dot = [[0.5, 0.5], [0.51, 0.5], [0.5, 0.51]];
        assert_eq!(snapped(&dot, &picture(1, 2), &Search::DEFAULT), dot);
    }
}
