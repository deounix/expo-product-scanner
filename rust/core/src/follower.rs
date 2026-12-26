use std::time::Duration;

use crate::{
    Mask, Scene, Thing,
    anchor::{Anchor, Following},
    camera::Picture,
    frame::Frame,
    light::Kind,
    mask::{Point, calmed},
    motion::Motion,
    outline::{evenly, in_equal_steps, raggedness, steadied},
    snap::{Search, snapped},
};

/// Most frames to keep from the one a look is made from up to now. A slow phone sees more of them
/// meanwhile, and then every second one will do.
const FRAMES_KEPT: usize = 12;

/// Two outlines less alike than this are not blended: it is another thing, or was seen differently.
const SAME_SHAPE: f32 = 0.6;

/// The same limit as for cut-outs.
const MOST_DOUBT: f32 = 0.12;

/// An outline that winds more than this has taken in some of the counter. No product looks like that.
const MOST_RAGGED: f32 = 1.2;
/// Counter joined to a thing by a strip less than twice this wide is cut off. In mask pixels.
const THREAD: usize = 3;

/// Steps of the line when its waves are taken out, and how high those are at most. Shares of the square.
const SPACING: f32 = 0.005;
const WAVES: f32 = 0.005;

/// Averaging the edge of the mask over this many points to either side leaves its pixels out.
const ROUGH: usize = 2;

/// The middle of a mask hardly moves by more than this unless the thing did.
const ASTRAY: f32 = 0.03;

/// No hand moves a thing further than this share of the square from one frame to the next.
const LONGEST_STEP: f32 = 0.15;
const SIZE_STEP: std::ops::Range<f32> = 0.9..1.11;

/// A thing whose middle was lost outside of this has left the square.
const INSIDE: std::ops::Range<f32> = 0.05..0.95;

/// A light that was lost glides to its new place, unless that is further than this.
pub const LONGEST_GLIDE: f32 = 0.2;
const GLIDE: Duration = Duration::from_millis(110);

/// The light is on screen about this much later than the frame it was worked out from.
const SHOWN_AFTER: Duration = Duration::from_millis(20);

/// A light the model has not seen again for this many looks goes out.
const LOOKS_LIT: usize = 3;

/// So does one whose thing was lost, when the next look is this late.
const LOST_LOOKS: f32 = 1.5;
const LOST_FOR: std::ops::RangeInclusive<Duration> =
    Duration::from_millis(200)..=Duration::from_millis(600);

/// A thing without print is taken to lie where it was while nothing changes there. Not for ever, as
/// something of the same colour may have taken its place.
const RESTS_FOR: Duration = Duration::from_millis(1500);
/// A slow phone gets this many looks to find it again, some of which are closer ones elsewhere.
const RESTS_LOOKS: f32 = 3.0;
const RESTS_AT_MOST: Duration = Duration::from_secs(4);

/// An outline to draw, in shares of the square as it was when the look was made.
#[derive(Clone, Debug, PartialEq)]
pub struct Light {
    pub id: String,
    pub kind: Kind,
    /// Whether it has probably taken in some of the counter.
    pub is_ragged: bool,
    /// Always as many points, in equal steps.
    pub edge: Vec<Point>,
}

/// Where a light belongs now.
#[derive(Clone, Debug, PartialEq)]
pub struct Place {
    pub id: String,
    /// From where the look saw it.
    pub motion: Motion,
    /// `false` when it is only the last place that is known.
    pub is_sure: bool,
}

struct Track {
    id: String,
    mask: Mask,
    anchor: Anchor,
    /// Of the mask.
    middle: Point,
    now: Motion,
    /// Where it was when the look under way began. `None` when nobody knew.
    at_look: Option<Motion>,
    /// Its motion from one frame to the next, and how long that took.
    step: Motion,
    took: Duration,
    hold: Hold,
    /// When a look last found it.
    seen: Duration,
    has_left: bool,
    glide: Option<Glide>,
    missed: usize,
    /// Whether only closer looks outline it. Those come seldom, so its light has to wait longer.
    is_hard: bool,
}

#[derive(Clone, Copy, PartialEq)]
enum Hold {
    Followed,
    /// There is too little to go by, but nothing has changed where it was.
    Resting,
    Lost {
        since: Duration,
    },
}

/// A picture whose edges can be searched, if there is one.
struct Subject(Option<Picture>);

struct Glide {
    from: Point,
    since: Duration,
}

/// Keeps lights on their things between two looks of the model. Times are measured from any fixed
/// point, by a clock that never stands still. The clock of a camera may.
#[derive(Default)]
pub struct Follower {
    /// Since the look under way began, or only the last one.
    frames: Vec<(Duration, Frame)>,
    /// How many came since then, and which of them stay: every one, every second, every fourth.
    since_look: usize,
    every: usize,
    /// What the look under way is made from, and since when.
    looking_at: Option<(Duration, Subject)>,
    looked_at: Option<Duration>,
    /// From the start of one look at the whole square to that of the next.
    look_gap: Duration,
    tracks: Vec<Track>,
    /// Things whose light went out since a look last outlined them. Nobody knows where they are now.
    given_up: Vec<String>,
}

impl Follower {
    /// Takes every frame and moves the lights along.
    pub fn see(&mut self, time: Duration, frame: Frame) {
        let before = self.frames.last().map_or(time, |(time, _)| *time);
        for track in self.tracks.iter_mut().filter(|t| !t.is_lost()) {
            track.follow(time, before, &frame);
        }
        let patience = self.look_gap.mul_f32(LOST_LOOKS);
        let patience = patience.clamp(*LOST_FOR.start(), *LOST_FOR.end());
        let rests_for = self.look_gap.mul_f32(RESTS_LOOKS);
        let rests_for = rests_for.clamp(RESTS_FOR, RESTS_AT_MOST);
        let given_up = self.tracks.extract_if(.., |track| {
            let patience = if track.is_hard {
                *LOST_FOR.end()
            } else {
                patience
            };
            let is_given_up = match track.hold {
                Hold::Followed => false,
                Hold::Resting => time.saturating_sub(track.seen) > rests_for,
                Hold::Lost { since } => time.saturating_sub(since) > patience,
            };
            track.has_left || is_given_up
        });
        self.given_up.extend(given_up.map(|track| track.id));
        self.make_room();
        self.frames.push((time, frame));
        self.since_look += 1;
    }

    /// A look at the last frame begins, or at a part of it. Takes the whole frame in colour.
    pub fn start_look(&mut self, picture: Option<Picture>) {
        let Some(last) = self.frames.pop() else {
            return;
        };
        self.looking_at = Some((last.0, Subject(picture)));
        self.frames = vec![last];
        (self.since_look, self.every) = (0, 1);
        for track in &mut self.tracks {
            track.at_look = (!track.is_lost()).then_some(track.now);
        }
    }

    /// Takes what a look at the whole square found and returns the lights for it. Ignores a look that
    /// began before [`Self::forget`].
    pub fn look(&mut self, scene: &Scene) -> Vec<Light> {
        let Some((began, Subject(picture))) = self.looking_at.take() else {
            return Vec::new();
        };
        if let Some(before) = self.looked_at.replace(began) {
            self.look_gap = began.saturating_sub(before);
        }
        let mut before = std::mem::take(&mut self.tracks);
        let mut lights = Vec::new();
        self.given_up
            .retain(|id| scene.things.iter().any(|thing| thing.id == *id));
        for thing in &scene.things {
            let known = before.iter().position(|track| track.id == thing.id);
            let known = known.map(|at| before.swap_remove(at));
            let known = match known {
                Some(mut track) if !thing.is_outlined => {
                    track.missed = 0;
                    track.is_hard = true;
                    self.tracks.push(track);
                    continue;
                }
                None if !thing.is_outlined && self.given_up.contains(&thing.id) => continue,
                known => known,
            };
            lights.extend(self.lit(thing, known.as_ref(), picture.as_ref()));
        }
        for mut track in before {
            track.missed += 1;
            // Whatever lies there now may only have the same shape. Or it is the same thing under
            // another name.
            let things = scene.things.iter().map(|thing| &thing.mask);
            let is_replaced = track.is_replaced_by(things.chain(&scene.others));
            if track.hold == Hold::Followed && track.missed < LOOKS_LIT && !is_replaced {
                self.tracks.push(track);
            }
        }
        lights
    }

    /// The same for a look at a part of the square. It says nothing about the rest, so every other
    /// light stays, unless it lies where this thing does.
    pub fn look_closer(&mut self, found: Option<&Thing>) -> Option<Light> {
        let (_, Subject(picture)) = self.looking_at.take()?;
        let thing = found.filter(|thing| thing.is_outlined)?;
        let known = self.tracks.iter().position(|track| track.id == thing.id);
        let known = known.map(|at| self.tracks.swap_remove(at));
        let mask = std::iter::once(&thing.mask);
        self.tracks
            .retain(|track| !track.is_replaced_by(mask.clone()));
        self.lit(thing, known.as_ref(), picture.as_ref())
    }

    fn lit(
        &mut self,
        thing: &Thing,
        known: Option<&Track>,
        picture: Option<&Picture>,
    ) -> Option<Light> {
        self.given_up.retain(|id| *id != thing.id);
        let track = self.renewed(thing, known);
        let is_ragged = raggedness(&track.mask.edge()) > MOST_RAGGED;
        let edge = if is_ragged {
            edge_of(&track.mask.trimmed(THREAD), picture)
        } else {
            edge_of(&track.mask, picture)
        };
        let edge = in_equal_steps(&edge)?;
        self.tracks.push(track);
        Some(Light {
            id: thing.id.clone(),
            kind: thing.kind,
            is_ragged,
            edge,
        })
    }

    #[must_use]
    pub fn places(&self) -> Vec<Place> {
        let now = self.frames.last().map_or(Duration::ZERO, |(time, _)| *time);
        self.tracks.iter().map(|track| track.place(now)).collect()
    }

    /// Puts all lights out.
    pub fn forget(&mut self) {
        self.tracks.clear();
        self.given_up.clear();
        self.looking_at = None;
        self.looked_at = None;
        // Nor can a look begin before the next frame.
        self.frames.clear();
    }

    fn make_room(&mut self) {
        if self.looking_at.is_none() {
            self.frames.clear();
            return;
        }
        if !self.since_look.is_multiple_of(self.every) {
            self.frames.pop();
        }
        if self.frames.len() == FRAMES_KEPT {
            self.every *= 2;
            let mut is_kept = false;
            self.frames.retain(|_| {
                is_kept = !is_kept;
                is_kept
            });
        }
    }

    fn renewed(&self, thing: &Thing, known: Option<&Track>) -> Track {
        // Where the look says otherwise, the follower went astray and has to start again from here.
        let then = known
            .filter(|track| track.was_near(&thing.mask))
            .and_then(|track| track.at_look);
        let mask = known
            .zip(then)
            .map(|(track, motion)| track.mask.moved(&motion))
            .filter(|earlier| earlier.overlap(&thing.mask) > SAME_SHAPE)
            .map_or_else(
                || thing.mask.clone(),
                |earlier| thing.mask.blended(&earlier),
            );
        let mut track = Track {
            id: thing.id.clone(),
            mask,
            anchor: self
                .frames
                .first()
                .map_or_else(Anchor::default, |(_, frame)| {
                    Anchor::new(frame, &thing.mask, &Following::DEFAULT)
                }),
            middle: middle_of(&thing.mask),
            now: Motion::NONE,
            at_look: None,
            step: Motion::NONE,
            took: Duration::ZERO,
            hold: Hold::Followed,
            seen: self.frames.last().map_or(Duration::ZERO, |(time, _)| *time),
            has_left: false,
            glide: None,
            missed: 0,
            is_hard: false,
        };
        let since = known.filter(|known| !known.is_lost());
        let went = since
            .zip(then)
            .map(|(known, then)| (known, then.back().then(&known.now)));
        self.catch_up(&mut track, went);
        if let (Some(known), Some((now, _))) = (known, self.frames.last())
            && (known.is_lost() || track.is_lost())
        {
            track.glide = known.glide_to(&track, *now);
        }
        track
    }

    /// Goes through the frames that came while the model was busy.
    fn catch_up(&self, track: &mut Track, went: Option<(&Track, Motion)>) {
        let mut frames = self.frames.iter();
        let Some(mut before) = frames.next().map(|(time, _)| *time) else {
            return;
        };
        if let Some((known, motion)) = went {
            // The last light knows the way, so only the end of it is looked at.
            if let Some((time, frame)) = frames.next_back() {
                track.now = motion;
                track.follow(*time, *time, frame);
                (track.step, track.took) = (known.step, known.took);
            }
            return;
        }
        for (time, frame) in frames {
            if track.is_lost() {
                break;
            }
            track.follow(*time, before, frame);
            before = *time;
        }
    }
}

fn middle_of(mask: &Mask) -> Point {
    mask.middle_and_reach()
        .map_or([0.5, 0.5], |(middle, _)| middle)
}

/// Where the model is unsure of the shape, looking for an edge in the picture only makes it ragged.
fn edge_of(mask: &Mask, picture: Option<&Picture>) -> Vec<Point> {
    let line = match picture.filter(|_| mask.doubt() <= MOST_DOUBT) {
        Some(picture) => snapped(&calmed(&mask.edge(), ROUGH), picture, &Search::DEFAULT),
        None => mask.outline(),
    };
    steadied(&evenly(&line, SPACING), WAVES)
}

impl Track {
    fn is_lost(&self) -> bool {
        matches!(self.hold, Hold::Lost { .. })
    }

    /// Whether it was here when the look began, as far as it knew.
    fn was_near(&self, mask: &Mask) -> bool {
        self.at_look.is_some_and(|motion| {
            let ([x, y], [mask_x, mask_y]) = (motion.of(self.middle), middle_of(mask));
            (x - mask_x).hypot(y - mask_y) < ASTRAY
        })
    }

    fn follow(&mut self, time: Duration, before: Duration, frame: &Frame) {
        let took = time.saturating_sub(before);
        let settings = Following::DEFAULT;
        let expected = self.now.then(&self.step_in(took));
        // A hand that stops or turns back is still where it was.
        let found = [expected, self.now].into_iter().find_map(|start| {
            let found = self.anchor.find(frame, start, &settings)?;
            (found.is_sure(&settings) && self.is_likely(&found.motion)).then_some(found)
        });
        if let Some(found) = found {
            (self.step, self.took) = (self.now.back().then(&found.motion), took);
            self.now = found.motion;
            self.hold = Hold::Followed;
        } else if self.anchor.is_unchanged(frame, &self.now) {
            (self.step, self.took) = (Motion::NONE, took);
            self.hold = Hold::Resting;
        } else {
            self.hold = Hold::Lost { since: time };
            self.has_left = self.is_outside(&expected);
        }
    }

    fn is_likely(&self, next: &Motion) -> bool {
        let ([x, y], [next_x, next_y]) = (self.now.of(self.middle), next.of(self.middle));
        (next_x - x).hypot(next_y - y) < LONGEST_STEP
            && SIZE_STEP.contains(&(next.size() / self.now.size()))
    }

    fn is_outside(&self, motion: &Motion) -> bool {
        let middle = motion.of(self.middle);
        middle.iter().any(|v| !INSIDE.contains(v))
    }

    fn is_replaced_by<'a>(&self, mut masks: impl Iterator<Item = &'a Mask>) -> bool {
        let Some(motion) = self.at_look else {
            return false;
        };
        let here = self.mask.moved(&motion);
        masks.any(|mask| mask.lies_on(&here))
    }

    /// How far it will have gone after a while, if it goes on like this.
    fn step_in(&self, time: Duration) -> Motion {
        if self.took.is_zero() {
            return Motion::NONE;
        }
        let share = time.as_secs_f32() / self.took.as_secs_f32();
        self.step.part(share.min(2.0))
    }

    fn place(&self, time: Duration) -> Place {
        let ahead = if self.is_lost() {
            self.now
        } else {
            self.now.then(&self.step_in(SHOWN_AFTER))
        };
        Place {
            id: self.id.clone(),
            motion: ahead.then(&Motion::shift(self.rest(time))),
            is_sure: !self.is_lost(),
        }
    }

    /// What is left of a glide.
    fn rest(&self, time: Duration) -> Point {
        self.glide.as_ref().map_or([0.0, 0.0], |glide| {
            let passed = time.saturating_sub(glide.since);
            let share = (passed.as_secs_f32() / GLIDE.as_secs_f32()).min(1.0);
            let left = f32::midpoint((share * std::f32::consts::PI).cos(), 1.0);
            glide.from.map(|v| v * left)
        })
    }

    fn glide_to(&self, next: &Self, time: Duration) -> Option<Glide> {
        let ([x, y], [next_x, next_y]) = (self.now.of(self.middle), next.now.of(next.middle));
        let [left, up] = self.rest(time);
        let from = [x + left - next_x, y + up - next_y];
        let is_near = from.iter().all(|v| v.abs() <= LONGEST_GLIDE);
        is_near.then_some(Glide { from, since: time })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mask::share_of;

    const SIDE: usize = 126;
    const TICK: Duration = Duration::from_nanos(33_333_333);

    /// A printed box with its left top corner here, in pixels.
    fn frame([left, top]: Point) -> Frame {
        let pixels: Vec<u8> = (0..SIDE * SIDE)
            .map(|at| {
                let (x, y) = (share_of(at % SIDE) - left, share_of(at / SIDE) - top);
                let is_box = (0.0..44.0).contains(&x) && (0.0..56.0).contains(&y);
                let print = 150.0 + 60.0 * (x * 0.5).sin() * (y * 0.37).cos();
                #[expect(
                    clippy::cast_possible_truncation,
                    clippy::cast_sign_loss,
                    reason = "0 to 255"
                )]
                let value = if is_box { print as u8 } else { 70 };
                value
            })
            .collect();
        Frame::new(&pixels).unwrap()
    }

    fn covered() -> Frame {
        Frame::new(&[120; SIDE * SIDE]).unwrap()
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

    fn thing(id: &str, place: Point) -> Scene {
        let thing = Thing {
            id: id.to_owned(),
            kind: Kind::Product,
            mask: mask(place),
            is_outlined: true,
        };
        Scene {
            things: vec![thing],
            ..Scene::default()
        }
    }

    fn tea(place: Point) -> Scene {
        thing("tea", place)
    }

    /// Two pixels to the right in every frame.
    fn on_its_way(at: u32) -> Point {
        [10.0 + 2.0 * f32::from(u16::try_from(at).unwrap()), 30.0]
    }

    /// The tea is lit from the first of these frames on, and stays where it was.
    fn lit() -> Follower {
        let mut follower = Follower::default();
        follower.see(Duration::ZERO, frame(on_its_way(0)));
        follower.start_look(None);
        assert_eq!(follower.look(&tea(on_its_way(0))).len(), 1);
        follower
    }

    fn look_at(follower: &mut Follower, time: u32, picture: Frame, scene: &Scene) {
        follower.see(TICK * time, picture);
        follower.start_look(None);
        follower.look(scene);
    }

    fn shift(follower: &Follower) -> f32 {
        let place = follower.places().pop().unwrap();
        let [x, _] = place.motion.of([0.4, 0.5]);
        (x - 0.4) * share_of(SIDE)
    }

    #[test]
    fn a_late_look_is_brought_up_to_date() {
        let mut follower = Follower::default();
        for at in 0..6 {
            follower.see(TICK * at, frame(on_its_way(at)));
            if at == 1 {
                follower.start_look(None);
            }
        }
        follower.look(&tea(on_its_way(1)));
        // Four frames since the look, and a little further until it is on screen.
        assert!((shift(&follower) - 9.2).abs() < 0.5, "{}", shift(&follower));
    }

    #[test]
    fn a_very_late_look_is_brought_up_to_date_too() {
        let mut follower = Follower::default();
        follower.see(Duration::ZERO, frame(on_its_way(0)));
        follower.start_look(None);
        let slow = |at: u32| [10.0 + 0.5 * f32::from(u16::try_from(at).unwrap()), 30.0];
        for at in 1..50 {
            follower.see(TICK * at, frame(slow(at)));
        }
        assert!(follower.frames.len() <= FRAMES_KEPT);
        follower.look(&tea(on_its_way(0)));
        assert!(follower.places()[0].is_sure);
        assert!(
            (shift(&follower) - 24.8).abs() < 0.7,
            "{}",
            shift(&follower)
        );
    }

    #[test]
    fn the_edge_search_is_left_out_when_the_mask_is_unsure() {
        let own = |at: usize| (40..80).contains(&(at % SIDE)) && (40..80).contains(&(at / SIDE));
        let bright: Vec<u8> = (0..SIDE * SIDE)
            .map(|at| if own(at) { 220 } else { 40 })
            .collect();
        let none = vec![128; SIDE * SIDE];
        let picture = Picture::new([&bright, &none, &none]).unwrap();
        let sure = mask([38.0, 38.0]);
        assert_ne!(edge_of(&sure, Some(&picture)), edge_of(&sure, None));
        let unsure = sure.blended(&Mask::new(vec![0.2; 96 * 96]).unwrap());
        assert_eq!(edge_of(&unsure, Some(&picture)), edge_of(&unsure, None));
    }

    #[test]
    fn a_covered_thing_keeps_its_light_where_it_was_but_not_for_long() {
        let mut follower = lit();
        follower.see(TICK, covered());
        assert!(shift(&follower).abs() < 0.1);
        assert!(!follower.places()[0].is_sure);
        follower.see(TICK * 6, covered());
        assert_eq!(follower.places().len(), 1);
        follower.see(TICK * 8, covered());
        assert!(follower.places().is_empty());
    }

    #[test]
    fn a_lost_light_waits_longer_when_looks_are_slow() {
        let mut follower = lit();
        look_at(&mut follower, 9, frame(on_its_way(0)), &tea(on_its_way(0)));
        follower.see(TICK * 10, covered());
        follower.see(TICK * 22, covered());
        assert_eq!(follower.places().len(), 1);
        follower.see(TICK * 24, covered());
        assert!(follower.places().is_empty());
    }

    /// A roll that lies across the whole square, so nothing tells how far down it is.
    fn plain(left: f32) -> (Frame, Scene) {
        let is_roll = |x: f32| (left..left + 44.0).contains(&x);
        let bright = (0..SIDE * SIDE).map(|at| {
            if is_roll(share_of(at % SIDE)) {
                150
            } else {
                70
            }
        });
        let pixels: Vec<u8> = bright.collect();
        let share = share_of(SIDE) / 96.0;
        let inside = (0..96 * 96).map(|at| {
            if is_roll(share_of(at % 96) * share) {
                1.0
            } else {
                0.0
            }
        });
        let thing = Thing {
            id: "roll".into(),
            kind: Kind::Product,
            mask: Mask::new(inside.collect()).unwrap(),
            is_outlined: true,
        };
        let scene = Scene {
            things: vec![thing],
            ..Scene::default()
        };
        (Frame::new(&pixels).unwrap(), scene)
    }

    fn plain_and_lit() -> Follower {
        let mut follower = Follower::default();
        let (frame, scene) = plain(30.0);
        follower.see(Duration::ZERO, frame);
        follower.start_look(None);
        follower.look(&scene);
        follower
    }

    #[test]
    fn a_plain_thing_keeps_its_light_while_it_lies_still() {
        let mut follower = plain_and_lit();
        for at in 1..40 {
            follower.see(TICK * at, plain(30.0).0);
            assert!(follower.places()[0].is_sure);
        }
        follower.see(TICK * 46, plain(30.0).0);
        assert!(follower.places().is_empty());
    }

    #[test]
    fn a_plain_thing_that_moves_is_lost() {
        let mut follower = plain_and_lit();
        follower.see(TICK, plain(33.0).0);
        assert!(!follower.places()[0].is_sure);
    }

    #[test]
    fn a_plain_thing_that_no_look_finds_goes_out_at_once() {
        let mut follower = plain_and_lit();
        follower.see(TICK, plain(30.0).0);
        follower.start_look(None);
        follower.look(&Scene::default());
        assert!(follower.places().is_empty());
    }

    #[test]
    fn a_thing_a_look_did_not_outline_keeps_the_place_it_was_followed_to() {
        let mut follower = lit();
        for at in 1..4 {
            follower.see(TICK * at, frame(on_its_way(at)));
        }
        let mut old = tea(on_its_way(2));
        old.things[0].is_outlined = false;
        for at in 4..12 {
            look_at(&mut follower, at, frame(on_its_way(3)), &old);
        }
        assert!((shift(&follower) - 6.0).abs() < 0.5, "{}", shift(&follower));
    }

    #[test]
    fn a_light_that_went_out_comes_back_only_with_a_new_outline() {
        let mut follower = lit();
        for at in 1..9 {
            follower.see(TICK * at, covered());
        }
        assert!(follower.places().is_empty());
        let mut old = tea(on_its_way(0));
        old.things[0].is_outlined = false;
        for at in 9..12 {
            look_at(&mut follower, at, covered(), &old);
            assert!(follower.places().is_empty());
        }
        look_at(&mut follower, 12, frame(on_its_way(0)), &tea(on_its_way(0)));
        look_at(&mut follower, 13, frame(on_its_way(0)), &old);
        assert_eq!(follower.places().len(), 1);
    }

    #[test]
    fn a_thing_that_only_closer_looks_outline_keeps_its_light_until_the_next_of_them() {
        let mut follower = lit();
        let mut old = tea(on_its_way(0));
        old.things[0].is_outlined = false;
        for at in 1..30 {
            follower.see(TICK * at, covered());
            assert_eq!(follower.places().len(), 1, "gone after {at} frames");
            match at % 12 {
                4 | 8 => {
                    follower.start_look(None);
                    follower.look(&old);
                }
                0 => {
                    follower.start_look(None);
                    follower.look_closer(tea(on_its_way(0)).things.first());
                }
                _ => {}
            }
        }
    }

    #[test]
    fn a_plain_thing_keeps_its_light_from_one_slow_look_to_the_next() {
        let mut follower = plain_and_lit();
        let (_, mut scene) = plain(30.0);
        scene.things[0].is_outlined = false;
        for at in 1..60 {
            if at % 20 == 0 {
                look_at(&mut follower, at, plain(30.0).0, &scene);
            } else {
                follower.see(TICK * at, plain(30.0).0);
            }
            assert_eq!(follower.places().len(), 1, "gone after {at} frames");
        }
    }

    #[test]
    fn a_closer_look_lights_what_it_found_and_leaves_the_rest_alone() {
        let mut follower = lit();
        let coffee = |place| thing("coffee", place).things.remove(0);
        for at in 1..9 {
            follower.see(TICK * at, frame(on_its_way(0)));
            follower.start_look(None);
            assert!(follower.look_closer(None).is_none());
        }
        assert_eq!(follower.places().len(), 1);

        follower.start_look(None);
        follower.see(TICK * 9, frame(on_its_way(0)));
        let beside = coffee([75.0, 30.0]);
        assert!(follower.look_closer(Some(&beside)).is_some());
        assert_eq!(follower.places().len(), 2);

        follower.start_look(None);
        assert!(follower.look_closer(Some(&coffee(on_its_way(0)))).is_some());
        assert_eq!(follower.places().len(), 1);
    }

    #[test]
    fn what_a_closer_look_found_is_brought_up_to_date() {
        let mut follower = Follower::default();
        for at in 0..6 {
            follower.see(TICK * at, frame(on_its_way(at)));
            if at == 1 {
                follower.start_look(None);
            }
        }
        follower.look_closer(tea(on_its_way(1)).things.first());
        assert!((shift(&follower) - 9.2).abs() < 0.5, "{}", shift(&follower));
    }

    #[test]
    fn closer_looks_do_not_shorten_how_long_a_lost_light_waits() {
        let mut follower = lit();
        look_at(&mut follower, 9, frame(on_its_way(0)), &tea(on_its_way(0)));
        for at in [12, 15, 18] {
            follower.see(TICK * at, frame(on_its_way(0)));
            follower.start_look(None);
            follower.look_closer(None);
        }
        follower.see(TICK * 19, covered());
        follower.see(TICK * 31, covered());
        assert_eq!(follower.places().len(), 1);
        follower.see(TICK * 33, covered());
        assert!(follower.places().is_empty());
    }

    #[test]
    fn something_else_in_its_place_puts_the_light_out() {
        let mut follower = lit();
        let swapped = Scene {
            others: vec![mask(on_its_way(0))],
            ..Scene::default()
        };
        look_at(&mut follower, 1, frame(on_its_way(0)), &swapped);
        assert!(follower.places().is_empty());
    }

    #[test]
    fn what_neither_the_look_nor_the_follower_sees_goes_out() {
        let mut follower = lit();
        look_at(&mut follower, 1, frame(on_its_way(0)), &Scene::default());
        assert_eq!(follower.places().len(), 1);
        look_at(&mut follower, 2, covered(), &Scene::default());
        assert!(follower.places().is_empty());
    }

    #[test]
    fn a_thing_the_looks_keep_missing_goes_out() {
        let mut follower = lit();
        for at in 1..4 {
            assert_eq!(follower.places().len(), 1);
            look_at(&mut follower, at, frame(on_its_way(0)), &Scene::default());
        }
        assert!(follower.places().is_empty());
    }

    #[test]
    fn a_thing_that_turns_out_to_be_another_has_one_light() {
        let mut follower = lit();
        let coffee = thing("coffee", on_its_way(0));
        look_at(&mut follower, 1, frame(on_its_way(0)), &coffee);
        let places = follower.places();
        assert_eq!(places.len(), 1);
        assert_eq!(places[0].id, "coffee");
    }

    #[test]
    fn a_light_that_was_lost_glides_to_its_new_place() {
        let mut follower = lit();
        follower.see(TICK, covered());
        let there = [20.0, 30.0];
        look_at(&mut follower, 2, frame(there), &tea(there));
        assert!((shift(&follower) + 10.0).abs() < 1.0);
        follower.see(TICK * 3, frame(there));
        assert!((-10.0..-5.0).contains(&shift(&follower)));
        for at in 4..7 {
            follower.see(TICK * at, frame(there));
        }
        assert!(shift(&follower).abs() < 0.3);
    }

    #[test]
    fn a_look_from_before_it_forgot_lights_nothing() {
        let mut follower = lit();
        follower.see(TICK, frame(on_its_way(1)));
        follower.start_look(None);
        follower.forget();
        assert!(follower.look(&tea(on_its_way(1))).is_empty());
        assert!(follower.places().is_empty());
    }
}
