use std::sync::{Arc, Mutex};
use std::time::Instant;

use matcher_core as core;

use crate::locked;

/// Where the guide square is in a camera frame.
#[derive(uniffi::Record)]
pub struct GuideInFrame {
    pub left: u32,
    pub top: u32,
    pub side: u32,
    /// How far the frame has to be turned clockwise to be upright.
    pub degrees: u32,
}

impl From<&GuideInFrame> for core::Crop {
    fn from(guide: &GuideInFrame) -> Self {
        Self {
            left: guide.left as usize,
            top: guide.top as usize,
            side: guide.side as usize,
            turn: match guide.degrees {
                90 => core::Turn::Quarter,
                180 => core::Turn::Half,
                270 => core::Turn::ThreeQuarters,
                _ => core::Turn::None,
            },
        }
    }
}

/// Bytes from one row, or from one pixel, to the next.
#[derive(uniffi::Record)]
pub struct Strides {
    pub row: u32,
    pub colour_row: u32,
    pub colour_pixel: u32,
}

#[derive(uniffi::Enum)]
pub enum LightKind {
    /// Beyond doubt.
    Product,
    /// It could be one of a few products.
    Doubtful,
    Stranger,
}

impl From<core::Kind> for LightKind {
    fn from(kind: core::Kind) -> Self {
        match kind {
            core::Kind::Product => Self::Product,
            core::Kind::Doubtful => Self::Doubtful,
            core::Kind::Stranger => Self::Stranger,
        }
    }
}

/// Everything to draw over the preview at one moment. Lengths are in dp or points, and places are
/// measured from the upper left corner of the guide.
#[derive(uniffi::Record)]
pub struct Drawing {
    /// How dark the whole preview is, except where a product lies.
    pub dim: f32,
    pub lights: Vec<Light>,
    /// When to draw again if no frame comes before. `None` when nothing is lit.
    pub again_in_millis: Option<u32>,
}

#[derive(uniffi::Record)]
pub struct Light {
    pub kind: LightKind,
    pub alpha: f32,
    /// Pairs of x and y as little-endian `f32`s. They run around the thing, always as many. A stranger
    /// has four corners of three points instead.
    pub line: Vec<u8>,
    /// The way out at each point, in the same form. Empty for a stranger.
    pub outward: Vec<u8>,
    /// How many dashes the line is made of, or 0 for an unbroken one.
    pub dashes: u32,
    pub rings: Vec<Ring>,
    pub tick: Option<Tick>,
}

/// Runs around a product, further out. `outward` of the light holds for its line too.
#[derive(uniffi::Record)]
pub struct Ring {
    pub line: Vec<u8>,
    pub width: f32,
    pub alpha: f32,
}

/// Marks a product that was just added.
#[derive(uniffi::Record)]
pub struct Tick {
    pub x: f32,
    pub y: f32,
    pub size: f32,
    pub alpha: f32,
}

impl From<core::Drawn> for Light {
    fn from(light: core::Drawn) -> Self {
        Self {
            kind: light.kind.into(),
            alpha: light.alpha,
            line: bytes(&light.line),
            outward: bytes(&light.outward),
            dashes: u32::try_from(light.dashes).unwrap_or(0),
            rings: light
                .rings
                .into_iter()
                .map(|ring| Ring {
                    line: bytes(&ring.line),
                    width: ring.width,
                    alpha: ring.alpha,
                })
                .collect(),
            tick: light.tick.map(|tick| Tick {
                x: tick.middle[0],
                y: tick.middle[1],
                size: tick.size,
                alpha: tick.alpha,
            }),
        }
    }
}

/// The same on both platforms. Lengths are in dp or points.
#[derive(uniffi::Record)]
pub struct LightStyle {
    /// The line around a product lies outside of its outline.
    pub product_width: f32,
    /// For things in doubt and strangers.
    pub mark_width: f32,
    /// A thin dark line on both sides keeps every line readable on a pale counter.
    pub casing_width: f32,
    pub casing_alpha: f32,
    /// How much of a dash and its gap is the dash.
    pub dash_share: f32,
    pub tick_radius: f32,
    /// A tick in a circle of radius 1: three points, as pairs of x and y.
    pub tick: Vec<f32>,
    pub tick_width: f32,
}

#[uniffi::export]
#[must_use]
pub fn light_style() -> LightStyle {
    LightStyle {
        product_width: 5.0,
        mark_width: 3.0,
        casing_width: 1.0,
        casing_alpha: 0.75,
        dash_share: 0.6,
        tick_radius: 18.0,
        tick: vec![-0.44, 0.03, -0.14, 0.33, 0.44, -0.31],
        tick_width: 4.0,
    }
}

fn bytes(points: &[core::Point]) -> Vec<u8> {
    let values = points.iter().flatten();
    values.flat_map(|value| value.to_le_bytes()).collect()
}

/// The lights on one camera preview. They stay on their things between the looks of the model.
#[derive(uniffi::Object)]
pub struct Spotlight {
    follower: Mutex<core::Follower>,
    /// Apart from the follower, so that drawing never waits for a look. Locked after it.
    glow: Mutex<core::Glow>,
    start: Instant,
}

#[uniffi::export]
impl Spotlight {
    #[uniffi::constructor]
    #[must_use]
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            follower: Mutex::default(),
            glow: Mutex::default(),
            start: Instant::now(),
        })
    }

    /// Moves the lights along. Takes the brightness of every camera frame as it arrives, because the
    /// times that cameras give cannot be relied on. Returns whether there is anything to draw.
    pub fn follow(&self, brightness: &[u8], row_stride: u32, guide: &GuideInFrame) -> bool {
        let now = self.start.elapsed();
        let plane = core::Plane {
            bytes: brightness,
            row_stride: row_stride as usize,
            pixel_stride: 1,
        };
        let Some(frame) = core::small(&plane, &guide.into()) else {
            return false;
        };
        let mut follower = locked(&self.follower);
        follower.see(now, frame);
        let mut glow = locked(&self.glow);
        glow.follow(&follower.places(), now);
        !glow.is_dark()
    }

    /// A look at the square or a part of it begins, at the frame that was followed last.
    pub fn start_look(
        &self,
        brightness: &[u8],
        blue: &[u8],
        red: &[u8],
        strides: &Strides,
        guide: &GuideInFrame,
    ) {
        let colour = |bytes| core::Plane {
            bytes,
            row_stride: strides.colour_row as usize,
            pixel_stride: strides.colour_pixel as usize,
        };
        let brightness = core::Plane {
            bytes: brightness,
            row_stride: strides.row as usize,
            pixel_stride: 1,
        };
        let colours = [&colour(blue), &colour(red)];
        let picture = core::in_colour(&brightness, colours, &guide.into());
        locked(&self.follower).start_look(picture);
    }

    /// Lets all lights fade out. A look that is still under way lights nothing. Returns whether there
    /// is anything left to draw.
    pub fn go_out(&self) -> bool {
        let mut follower = locked(&self.follower);
        follower.forget();
        let mut glow = locked(&self.glow);
        glow.go_out(self.start.elapsed());
        !glow.is_dark()
    }

    /// Marks a product as added, if its light is on.
    pub fn confirm(&self, product_id: &str) {
        locked(&self.glow).confirm(product_id, self.start.elapsed());
    }

    /// `side` is how large the guide is on screen. With `is_calm` nothing moves by itself.
    pub fn draw(&self, side: f32, is_calm: bool) -> Drawing {
        let drawing = locked(&self.glow).draw(side, is_calm, self.start.elapsed());
        Drawing {
            dim: drawing.dim,
            lights: drawing.lights.into_iter().map(Light::from).collect(),
            again_in_millis: drawing
                .again_in
                .map(|time| u32::try_from(time.as_millis()).unwrap_or(u32::MAX)),
        }
    }
}

impl Spotlight {
    pub(crate) fn light(&self, scene: &core::Scene) {
        let mut follower = locked(&self.follower);
        let lights = follower.look(scene);
        let mut glow = locked(&self.glow);
        glow.show(
            lights,
            !scene.others.is_empty(),
            &follower.places(),
            self.start.elapsed(),
        );
    }

    /// For a look at a part of the square, which may have found one thing there.
    pub(crate) fn light_one(&self, found: Option<&core::Thing>) {
        let mut follower = locked(&self.follower);
        let light = follower.look_closer(found);
        let mut glow = locked(&self.glow);
        glow.show_one(light, &follower.places(), self.start.elapsed());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const GUIDE: GuideInFrame = GuideInFrame {
        left: 388,
        top: 108,
        side: 504,
        degrees: 90,
    };

    const STRIDES: Strides = Strides {
        row: 1280,
        colour_row: 1280,
        colour_pixel: 2,
    };

    fn milk() -> core::Scene {
        let is_on = |at: usize| (3..9).contains(&(at % 12)) && (3..9).contains(&(at / 12));
        let mask = (0..144).map(|at| if is_on(at) { 1.0 } else { 0.0 });
        let milk = core::Thing {
            id: "milk".into(),
            kind: core::Kind::Product,
            mask: core::Mask::new(mask.collect()).unwrap(),
            is_outlined: true,
        };
        core::Scene {
            things: vec![milk],
            ..core::Scene::default()
        }
    }

    fn see(spotlight: &Spotlight) {
        let (bright, colours) = (vec![90; 1280 * 720], vec![128; 1280 * 360]);
        spotlight.follow(&bright, 1280, &GUIDE);
        spotlight.start_look(&bright, &colours, &colours[1..], &STRIDES, &GUIDE);
    }

    #[test]
    fn a_look_lights_what_it_was_made_from() {
        let spotlight = Spotlight::new();
        spotlight.light(&milk());
        assert!(spotlight.draw(250.0, false).lights.is_empty());

        see(&spotlight);
        spotlight.light(&milk());
        let drawing = spotlight.draw(250.0, false);
        assert_eq!(drawing.lights.len(), 1);
        let light = &drawing.lights[0];
        assert_eq!(light.line.len(), core::OUTLINE_POINTS * 8);
        assert_eq!(light.outward.len(), light.line.len());
        assert_eq!(drawing.again_in_millis, Some(0));
    }

    #[test]
    fn a_closer_look_that_finds_nothing_leaves_the_lights_on() {
        let spotlight = Spotlight::new();
        see(&spotlight);
        spotlight.light(&milk());
        for _ in 0..5 {
            see(&spotlight);
            spotlight.light_one(None);
            assert_eq!(spotlight.draw(250.0, false).lights.len(), 1);
        }
    }

    #[test]
    fn a_closer_look_lights_what_it_found() {
        let spotlight = Spotlight::new();
        see(&spotlight);
        spotlight.light_one(milk().things.first());
        assert_eq!(spotlight.draw(250.0, false).lights.len(), 1);
    }

    #[test]
    fn a_look_from_before_the_lights_went_out_lights_nothing() {
        let spotlight = Spotlight::new();
        see(&spotlight);
        spotlight.go_out();
        spotlight.light(&milk());
        let drawing = spotlight.draw(250.0, false);
        assert!(drawing.lights.is_empty() && drawing.again_in_millis.is_none());
    }

    #[test]
    fn a_frame_without_enough_pixels_is_left_out() {
        let spotlight = Spotlight::new();
        spotlight.follow(&[0; 9], 1280, &GUIDE);
        spotlight.start_look(&[0; 9], &[], &[], &STRIDES, &GUIDE);
        spotlight.light(&milk());
        assert!(spotlight.draw(250.0, false).lights.is_empty());
    }
}
