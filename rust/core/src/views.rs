use crate::mask::{Point, share_of};

/// Red, green, blue and one more, in any order.
const CHANNELS: usize = 4;

type Pixel = [u8; CHANNELS];

/// Eighths of a full turn.
const TURNS: u8 = 8;

/// Turned by an eighth, a photo has to be smaller to fit.
const CORNERWAYS: f32 = 0.8;

/// How much narrower a leaning photo gets on its far side, at each end and as a share of its side.
const LEAN: f32 = 0.18;

const DIM: f32 = 0.3;

#[derive(Clone, Copy, Debug)]
enum View {
    /// By this many eighths.
    Turned(u8),
    /// With the side that is this many eighths around further away.
    Leaning(u8),
    Dim,
}

/// The photo as it would look if the product lay another way round, leaned, or stood in dim light.
/// The model knows a product much less well then, unless it was described like that before.
///
/// Takes the rows of a square photo, top to bottom. `None` if it is not square.
#[must_use]
pub fn views(photo: &[u8]) -> Option<Vec<Vec<u8>>> {
    let (pixels, rest) = photo.as_chunks::<CHANNELS>();
    let side = pixels.len().isqrt();
    if pixels.is_empty() || side * side != pixels.len() || !rest.is_empty() {
        return None;
    }
    let photo = Photo {
        pixels,
        side,
        around: rim_colour(pixels, side),
    };
    let turned = (1..TURNS).map(View::Turned);
    let leaning = (0..TURNS).step_by(2).map(View::Leaning);
    let all = turned.chain(leaning).chain([View::Dim]);
    Some(all.map(|view| photo.seen_as(view)).collect())
}

impl View {
    /// The point of the photo that this view shows at `point`. Both count from the middle.
    fn source(self, point: Point) -> Point {
        match self {
            Self::Turned(eighths) => {
                let size = if eighths % 2 == 0 { 1.0 } else { CORNERWAYS };
                turn(point, eighths).map(|share| share / size)
            }
            Self::Leaning(eighths) => turn(lean(turn(point, TURNS - eighths)), eighths),
            Self::Dim => point,
        }
    }

    fn light(self) -> f32 {
        if matches!(self, Self::Dim) { DIM } else { 1.0 }
    }
}

fn turn([x, y]: Point, eighths: u8) -> Point {
    let angle = std::f32::consts::TAU * f32::from(eighths) / f32::from(TURNS);
    let (sin, cos) = angle.sin_cos();
    [cos * x - sin * y, sin * x + cos * y]
}

/// The upper edge keeps its place, and the lower one shows only the middle of the photo's.
fn lean([x, y]: Point) -> Point {
    let slope = LEAN / (1.0 - LEAN);
    let depth = 1.0 + 2.0 * slope * y;
    [(1.0 - slope) * x / depth, (y + slope / 2.0) / depth]
}

struct Photo<'a> {
    pixels: &'a [Pixel],
    side: usize,
    /// Goes where a view shows more than the photo does.
    around: Pixel,
}

impl Photo<'_> {
    fn seen_as(&self, view: View) -> Vec<u8> {
        let side = share_of(self.side);
        let share = |at: usize| (share_of(at) + 0.5) / side - 0.5;
        let mut seen = Vec::with_capacity(self.pixels.len() * CHANNELS);
        for y in (0..self.side).map(share) {
            for x in (0..self.side).map(share) {
                let source = view.source([x, y]).map(|share| (share + 0.5) * side - 0.5);
                seen.extend(self.blend(source).map(|value| level(value * view.light())));
            }
        }
        seen
    }

    /// The colour at a place between four pixels.
    fn blend(&self, [x, y]: Point) -> [f32; CHANNELS] {
        let (left, top) = (x.floor(), y.floor());
        let (right, below) = (x - left, y - top);
        let corners = [
            (left, top, (1.0 - right) * (1.0 - below)),
            (left + 1.0, top, right * (1.0 - below)),
            (left, top + 1.0, (1.0 - right) * below),
            (left + 1.0, top + 1.0, right * below),
        ];
        let weighted =
            corners.map(|(x, y, weight)| self.pixel(x, y).map(|v| f32::from(v) * weight));
        weighted.into_iter().fold([0.0; CHANNELS], added)
    }

    fn pixel(&self, x: f32, y: f32) -> Pixel {
        let last = share_of(self.side - 1);
        // The edge of a photo turned by a quarter can come out just beside it.
        let is_beside = |at: f32| at < -1.0 || at > last + 1.0;
        if is_beside(x) || is_beside(y) {
            return self.around;
        }
        let at = whole(y.min(last)) * self.side + whole(x.min(last));
        self.pixels.get(at).copied().unwrap_or(self.around)
    }
}

fn rim_colour(pixels: &[Pixel], side: usize) -> Pixel {
    let is_rim = |at: usize| {
        let (row, column) = (at / side, at % side);
        row.min(column) == 0 || row.max(column) == side - 1
    };
    let rim = pixels.iter().enumerate().filter(|(at, _)| is_rim(*at));
    let (sum, count) = rim.fold(([0.0; CHANNELS], 0), |(sum, count), (_, pixel)| {
        (added(sum, pixel.map(f32::from)), count + 1)
    });
    sum.map(|total| level(total / share_of(count)))
}

fn added(mut sum: [f32; CHANNELS], more: [f32; CHANNELS]) -> [f32; CHANNELS] {
    for (total, value) in sum.iter_mut().zip(more) {
        *total += value;
    }
    sum
}

/// Below zero is zero.
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "a cast from a float stops at the limits of the type"
)]
fn whole(value: f32) -> usize {
    value as usize
}

#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "a cast from a float stops at the limits of the type"
)]
fn level(value: f32) -> u8 {
    value.round() as u8
}

#[cfg(test)]
mod tests {
    use super::*;

    const SIDE: usize = 16;

    /// Black, with one white pixel.
    fn photo(row: usize, column: usize) -> Vec<u8> {
        let is_lit = |at: usize| at == row * SIDE + column;
        (0..SIDE * SIDE)
            .flat_map(|at| [if is_lit(at) { 255 } else { 0 }; CHANNELS])
            .collect()
    }

    fn brightest(view: &[u8]) -> (usize, usize) {
        let (pixels, _) = view.as_chunks::<CHANNELS>();
        let at = (0..pixels.len()).max_by_key(|at| pixels[*at][0]).unwrap();
        (at / SIDE, at % SIDE)
    }

    #[test]
    fn a_photo_is_seen_from_every_side() {
        let seen = views(&photo(2, 5)).unwrap();
        assert_eq!(seen.len(), 12);
        assert!(seen.iter().all(|view| view.len() == SIDE * SIDE * CHANNELS));
        assert_eq!(brightest(&seen[1]), (10, 2));
        assert_eq!(brightest(&seen[3]), (13, 10));
        assert_eq!(brightest(&seen[5]), (5, 13));
        assert_eq!(seen[1][(10 * SIDE + 2) * CHANNELS], 255);
    }

    #[test]
    fn what_a_view_shows_beside_the_photo_has_the_colour_of_its_rim() {
        let grey = vec![90; SIDE * SIDE * CHANNELS];
        let seen = views(&grey).unwrap();
        for view in &seen[..11] {
            assert_eq!(view, &grey);
        }
        assert_eq!(seen[11], vec![27; SIDE * SIDE * CHANNELS]);
    }

    #[test]
    fn a_leaning_photo_is_narrower_on_one_side() {
        let is_near = |[x, y]: Point, [a, b]: Point| (x - a).hypot(y - b) < 0.001;
        assert!(is_near(lean([0.5, -0.5]), [0.5, -0.5]));
        assert!(is_near(lean([0.5, 0.5]), [0.5 - LEAN, 0.5]));
    }

    #[test]
    fn only_a_square_photo_will_do() {
        assert_eq!(views(&[]), None);
        assert_eq!(views(&[0; 12]), None);
        assert_eq!(views(&[0; 17]), None);
    }
}
