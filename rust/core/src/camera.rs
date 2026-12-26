use crate::{
    frame::Frame,
    mask::{share_of, whole},
};

/// About as many pixels a side as following needs.
const SMALL_SIDE: usize = 126;

/// One plane of a camera frame, as the camera laid it out.
#[derive(Clone, Copy)]
pub struct Plane<'a> {
    pub bytes: &'a [u8],
    pub row_stride: usize,
    pub pixel_stride: usize,
}

/// Clockwise, to get from the frame to an upright picture.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Turn {
    None,
    Quarter,
    Half,
    ThreeQuarters,
}

/// A square of a plane, in pixels of that plane.
#[derive(Clone, Copy, Debug)]
pub struct Crop {
    pub left: usize,
    pub top: usize,
    pub side: usize,
    pub turn: Turn,
}

/// Takes the brightness of a frame, and the guide in it.
#[must_use]
pub fn small(brightness: &Plane, guide: &Crop) -> Option<Frame> {
    let shrink = (guide.side / SMALL_SIDE).max(1);
    Frame::new(&upright(brightness, guide, shrink)?)
}

/// The same in colour and twice as large. Colours have half as many pixels a side as the brightness.
#[must_use]
pub fn in_colour(brightness: &Plane, [blue, red]: [&Plane; 2], guide: &Crop) -> Option<Picture> {
    let shrink = (guide.side / SMALL_SIDE / 4).max(1);
    let half = Crop {
        left: guide.left / 2,
        top: guide.top / 2,
        side: guide.side / 2,
        ..*guide
    };
    Picture::new([
        &upright(brightness, guide, 2 * shrink)?,
        &upright(blue, &half, shrink)?,
        &upright(red, &half, shrink)?,
    ])
}

/// A square of a plane, upright and `shrink` times smaller. `None` when the plane does not hold it.
#[must_use]
pub fn upright(plane: &Plane, crop: &Crop, shrink: usize) -> Option<Vec<u8>> {
    let side = crop.side / shrink.max(1);
    if side == 0 || plane.pixel_stride == 0 {
        return None;
    }
    let last = side - 1;
    let mut picture = vec![0; side * side];
    let mut sums = vec![0_u32; side];
    let all = u32::try_from(shrink * shrink).ok()?;
    for row in 0..side {
        sums.fill(0);
        for line in row * shrink..(row + 1) * shrink {
            let start = (crop.top + line) * plane.row_stride + crop.left * plane.pixel_stride;
            let length = (side * shrink - 1) * plane.pixel_stride + 1;
            let line = plane.bytes.get(start..start + length)?;
            match (plane.pixel_stride, shrink) {
                // Sizes known beforehand let the compiler take many pixels at once.
                (1, 4) => add::<4>(&mut sums, line),
                (1, 2) => add::<2>(&mut sums, line),
                (stride, _) => {
                    let pixels = line.iter().step_by(stride).enumerate();
                    for (at, pixel) in pixels {
                        if let Some(sum) = sums.get_mut(at / shrink) {
                            *sum += u32::from(*pixel);
                        }
                    }
                }
            }
        }
        for (column, sum) in sums.iter().enumerate() {
            let at = match crop.turn {
                Turn::None => row * side + column,
                Turn::Quarter => column * side + last - row,
                Turn::Half => (last - row) * side + last - column,
                Turn::ThreeQuarters => (last - column) * side + row,
            };
            *picture.get_mut(at)? = u8::try_from((sum + all / 2) / all).unwrap_or(u8::MAX);
        }
    }
    Some(picture)
}

fn add<const SHRINK: usize>(sums: &mut [u32], line: &[u8]) {
    for (sum, pixels) in sums.iter_mut().zip(line.as_chunks::<SHRINK>().0) {
        *sum += pixels.iter().map(|v| u32::from(*v)).sum::<u32>();
    }
}

/// A change of this much brightness or colour looks about as large in each of them.
const WEIGHTS: [f32; 3] = [1.7 / 255.0, 1.8 / 255.0, 1.6 / 255.0];

/// The picture a mask was made from: brightness and two colours, all of one size.
#[derive(Clone, Debug)]
pub struct Picture {
    side: usize,
    pixels: Vec<[f32; 3]>,
}

impl Picture {
    #[must_use]
    pub fn new([brightness, blue, red]: [&[u8]; 3]) -> Option<Self> {
        let side = brightness.len().isqrt();
        let is_square = side > 1 && side * side == brightness.len();
        if !is_square || blue.len() != brightness.len() || red.len() != brightness.len() {
            return None;
        }
        let pixels = brightness.iter().zip(blue).zip(red);
        let [y, u, v] = WEIGHTS;
        Some(Self {
            side,
            pixels: pixels
                .map(|((bright, blue), red)| {
                    [
                        f32::from(*bright) * y,
                        f32::from(*blue) * u,
                        f32::from(*red) * v,
                    ]
                })
                .collect(),
        })
    }

    /// Between pixels, and as on the rim outside of it.
    #[must_use]
    pub fn at(&self, [x, y]: [f32; 2]) -> [f32; 3] {
        let last = share_of(self.side - 1) - 0.001;
        let place = |v: f32| (v * share_of(self.side) - 0.5).clamp(0.0, last);
        let (x, y) = (place(x), place(y));
        let start = whole(y) * self.side + whole(x);
        let two = |at: usize| self.pixels.get(at..at + 2);
        let (Some(&[left, next]), Some(&[lower, lower_next])) =
            (two(start), two(start + self.side))
        else {
            return [0.0; 3];
        };
        let (right, below) = (x.fract(), y.fract());
        let upper = mixed(left, next, right);
        mixed(upper, mixed(lower, lower_next, right), below)
    }
}

fn mixed(mut from: [f32; 3], to: [f32; 3], share: f32) -> [f32; 3] {
    for (from, to) in from.iter_mut().zip(to) {
        *from += (to - *from) * share;
    }
    from
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::frame::Grey;

    const FRAME: [u8; 12] = [9, 0, 1, 9, 9, 2, 3, 9, 9, 9, 9, 9];

    fn turned(turn: Turn) -> Vec<u8> {
        let plane = Plane {
            bytes: &FRAME,
            row_stride: 4,
            pixel_stride: 1,
        };
        upright(
            &plane,
            &Crop {
                left: 1,
                top: 0,
                side: 2,
                turn,
            },
            1,
        )
        .unwrap()
    }

    #[test]
    fn turns_clockwise() {
        assert_eq!(turned(Turn::None), [0, 1, 2, 3]);
        assert_eq!(turned(Turn::Quarter), [2, 0, 3, 1]);
        assert_eq!(turned(Turn::Half), [3, 2, 1, 0]);
        assert_eq!(turned(Turn::ThreeQuarters), [1, 3, 0, 2]);
    }

    #[test]
    fn every_size_shrinks_alike() {
        let bytes: Vec<u8> = (0..=255).collect();
        for shrink in [2, 4] {
            let crop = Crop {
                left: 0,
                top: 0,
                side: 8,
                turn: Turn::None,
            };
            let dense = Plane {
                bytes: &bytes,
                row_stride: 16,
                pixel_stride: 1,
            };
            let doubled: Vec<u8> = bytes.iter().flat_map(|v| [*v, 0]).collect();
            let spread = Plane {
                bytes: &doubled,
                row_stride: 32,
                pixel_stride: 2,
            };
            let small = upright(&dense, &crop, shrink);
            assert!(small.is_some() && small == upright(&spread, &crop, shrink));
        }
    }

    #[test]
    fn a_frame_gives_a_small_picture_and_one_in_colour() {
        let bright = vec![90; 1280 * 720];
        // Both colours in one plane, taking turns.
        let colours = vec![128; 1280 * 360];
        let guide = Crop {
            left: 388,
            top: 108,
            side: 504,
            turn: Turn::Quarter,
        };
        let plane = |bytes, pixel_stride| Plane {
            bytes,
            row_stride: 1280,
            pixel_stride,
        };
        let frame = small(&plane(&bright, 1), &guide).unwrap();
        assert_eq!(frame.levels().next().map(Grey::side), Some(126));
        let red = &colours[1..];
        let colours = [&plane(&colours, 2), &plane(red, 2)];
        assert!(in_colour(&plane(&bright, 1), colours, &guide).is_some());
        assert!(in_colour(&plane(&bright[..9], 1), colours, &guide).is_none());
    }

    #[test]
    fn shrinks_and_skips_the_other_colour() {
        let bytes = [10, 0, 20, 0, 30, 0, 40];
        let plane = Plane {
            bytes: &bytes,
            row_stride: 4,
            pixel_stride: 2,
        };
        let crop = Crop {
            left: 0,
            top: 0,
            side: 2,
            turn: Turn::None,
        };
        assert_eq!(upright(&plane, &crop, 2), Some(vec![25]));
        assert_eq!(upright(&plane, &Crop { top: 1, ..crop }, 2), None);
    }
}
