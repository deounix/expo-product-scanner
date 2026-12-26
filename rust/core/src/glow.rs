use std::time::Duration;

use crate::{
    follower::{Light, Place},
    light::Kind,
    mask::{Point, share_of},
    motion::Motion,
    outline::outward,
};

// Lengths are in dp, or points on an iPhone.

/// Points are kept this far inside the square, so its frame does not cover the light.
const INSET: f32 = 8.0;

/// How much of the surroundings of a product goes dark.
const DIM: f32 = 0.55;
/// The same while the light may be wrong: another thing lies there that is not lit, the outline has
/// taken in some of the counter, or the product was lost.
const DIM_IN_DOUBT: f32 = 0.25;
/// Doubt that comes and goes should not make the picture flicker.
const CLEAR_AFTER: Duration = Duration::from_millis(700);

const APPEARS: Duration = Duration::from_millis(120);
const VANISHES: Duration = Duration::from_millis(180);
const DIMS: Duration = Duration::from_millis(200);
const BRIGHTENS: Duration = Duration::from_millis(300);
/// For the outline of one look to turn into that of the next.
const RESHAPES: Duration = Duration::from_millis(120);

/// A light never crosses more of the counter than this. It goes out, and another one comes on.
const LONGEST_JUMP: f32 = 0.1;

/// The ring that closes in on a product when it is recognised.
const FOUND: Duration = Duration::from_millis(300);
const FOUND_FROM: f32 = 18.0;
const FOUND_WIDTH: f32 = 5.0;
/// Only for a product that was not lit just before.
const FORGOTTEN: Duration = Duration::from_secs(2);

/// The ring that goes out from a product when it is added.
const ADDED: Duration = Duration::from_millis(400);
const ADDED_FROM: f32 = 3.0;
const ADDED_WAY: f32 = 20.0;
const ADDED_WIDTH: f32 = 6.0;

const TICK: Duration = Duration::from_millis(900);
const TICK_APPEARS: Duration = Duration::from_millis(80);
const TICK_GROWS: Duration = Duration::from_millis(160);
const TICK_VANISHES: Duration = Duration::from_millis(200);
const TICK_FROM: f32 = 0.6;
/// The tick lies at least this far inside the square.
const TICK_INSET: f32 = 24.0;

/// All of them go evenly into the points of an outline.
const DASHES: [usize; 5] = [8, 12, 16, 24, 36];
/// A dash and its gap are this long at most.
const LONGEST_DASH: f32 = 30.0;
/// How far past a limit the outline has to be before the dashes change.
const DASH_SLACK: f32 = 0.1;

const CORNER_GAP: f32 = 6.0;
const CORNER_LEG: f32 = 18.0;
const MOST_LEG: f32 = 0.3;

/// Without news from the camera for this long nobody knows where the things are.
const SILENCE: Duration = Duration::from_secs(1);

/// Everything to draw at one moment.
#[derive(Debug, Default, PartialEq)]
pub struct Drawing {
    /// Of the whole preview, except for products.
    pub dim: f32,
    pub lights: Vec<Drawn>,
    /// When to draw again if the camera has nothing new. `None` when nothing is lit.
    pub again_in: Option<Duration>,
}

/// One light. Its place is measured from the upper left corner of the square.
#[derive(Debug, PartialEq)]
pub struct Drawn {
    pub kind: Kind,
    pub alpha: f32,
    /// Runs around the thing. For a stranger it is four corners of three points each.
    pub line: Vec<Point>,
    /// The way out at each point. Empty for a stranger.
    pub outward: Vec<Point>,
    /// 0 for an unbroken line.
    pub dashes: usize,
    pub rings: Vec<Ring>,
    pub tick: Option<Tick>,
}

/// Runs around a product, further out. The ways out are those of its outline.
#[derive(Clone, Debug, PartialEq)]
pub struct Ring {
    pub line: Vec<Point>,
    pub width: f32,
    pub alpha: f32,
}

/// Marks a product that was added.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Tick {
    pub middle: Point,
    pub size: f32,
    pub alpha: f32,
}

struct Lit {
    id: String,
    kind: Kind,
    /// The outline that is turning into `edge`.
    before: Vec<Point>,
    edge: Vec<Point>,
    reshaped: Duration,
    motion: Motion,
    fade: Fade,
    /// Its thing is lit somewhere else already.
    is_left_behind: bool,
    dashes: usize,
    found: Option<Duration>,
    added: Option<Duration>,
}

/// What the lights look like at any moment. Times are measured from any fixed point.
#[derive(Default)]
pub struct Glow {
    lit: Vec<Lit>,
    dim: Fade,
    /// Whether it is as dark as can be.
    clear: Fade,
    /// Whether the last look gave reason to doubt the light, and when there last was any.
    is_in_doubt: bool,
    doubted: Option<Duration>,
    /// When products that are dark now were last lit.
    dark: Vec<(String, Duration)>,
    heard: Duration,
}

impl Glow {
    /// Takes the outlines of a look and where they belong by now, and whether other things lie there.
    pub fn show(&mut self, lights: Vec<Light>, is_crowded: bool, places: &[Place], now: Duration) {
        self.is_in_doubt = is_crowded || lights.iter().any(|light| light.is_ragged);
        for light in lights {
            self.turn_on(light, places, now);
        }
        self.follow(places, now);
    }

    /// The same for a look at a part of the square, which says nothing about the other lights.
    pub fn show_one(&mut self, light: Option<Light>, places: &[Place], now: Duration) {
        if let Some(light) = light {
            self.is_in_doubt |= light.is_ragged;
            self.turn_on(light, places, now);
        }
        self.follow(places, now);
    }

    fn turn_on(&mut self, light: Light, places: &[Place], now: Duration) {
        let motion = places.iter().find(|place| place.id == light.id);
        let motion = motion.map_or(Motion::NONE, |place| place.motion);
        let mut lit = self.lit.iter_mut().filter(|lit| !lit.is_left_behind);
        let known = lit.find(|lit| lit.id == light.id && lit.kind == light.kind);
        let is_known = known.is_some();
        if let Some(known) = known {
            if known.is_near(&light.edge, &motion) {
                known.reshape(light.edge, motion, now);
                return;
            }
            known.is_left_behind = true;
        }
        self.lit
            .retain(|lit| lit.id != light.id || lit.is_left_behind);
        let is_new = light.kind == Kind::Product && !is_known && !self.was_lit(&light.id, now);
        self.lit.push(Lit {
            id: light.id,
            kind: light.kind,
            before: Vec::new(),
            edge: light.edge,
            reshaped: now,
            motion,
            fade: Fade::default(),
            is_left_behind: false,
            dashes: 0,
            found: is_new.then_some(now),
            added: None,
        });
    }

    /// Takes where every light belongs. One that is left out goes out.
    pub fn follow(&mut self, places: &[Place], now: Duration) {
        self.heard = now;
        for lit in &mut self.lit {
            let mut own = places.iter().filter(|_| !lit.is_left_behind);
            let place = own.find(|place| place.id == lit.id);
            if let Some(place) = place {
                lit.motion = place.motion;
            }
            lit.fade.turn(place.is_some(), LIGHT, now);
        }
        if self.is_in_doubt || places.iter().any(|place| !place.is_sure) {
            self.doubted = Some(now);
        }
        let mut lit = self.lit.iter();
        let is_dim = lit.any(|lit| lit.kind == Kind::Product && lit.fade.is_on);
        let is_clear = self
            .doubted
            .is_none_or(|at| now.saturating_sub(at) >= CLEAR_AFTER);
        if self.dim.at(SURROUNDINGS, now) > 0.0 {
            self.clear.turn(is_clear, SURROUNDINGS, now);
        } else {
            self.clear = Fade::ended(is_clear);
        }
        self.dim.turn(is_dim, SURROUNDINGS, now);
    }

    /// Nothing is lit, and nothing is on its way out.
    #[must_use]
    pub fn is_dark(&self) -> bool {
        self.lit.is_empty()
    }

    pub fn go_out(&mut self, now: Duration) {
        self.follow(&[], now);
    }

    /// Marks every pack of a product that is lit as added.
    pub fn confirm(&mut self, product_id: &str, now: Duration) {
        let packs = self.lit.iter_mut().filter(|lit| lit.is_of(product_id));
        for pack in packs.filter(|lit| lit.fade.is_on) {
            pack.added = Some(now);
        }
    }

    /// `side` is the square's on screen. Without motion things only fade.
    pub fn draw(&mut self, side: f32, is_calm: bool, now: Duration) -> Drawing {
        if now.saturating_sub(self.heard) >= SILENCE && self.lit.iter().any(|lit| lit.fade.is_on) {
            self.go_out(now);
        }
        self.forget_dark_ones(now);
        let deepest = DIM_IN_DOUBT + (DIM - DIM_IN_DOUBT) * self.clear.at(SURROUNDINGS, now);
        let dim = deepest * self.dim.at(SURROUNDINGS, now);
        let lights: Vec<Drawn> = self
            .lit
            .iter_mut()
            .map(|lit| lit.draw(side, is_calm, now))
            .collect();
        let is_moving = self.dim.is_changing(SURROUNDINGS, now)
            || self.clear.is_changing(SURROUNDINGS, now)
            || self.lit.iter().any(|lit| lit.is_changing(now));
        let again_in = if is_moving {
            Some(Duration::ZERO)
        } else {
            let silent = now.saturating_sub(self.heard);
            (!lights.is_empty()).then(|| SILENCE.saturating_sub(silent))
        };
        Drawing {
            dim,
            lights,
            again_in,
        }
    }

    fn was_lit(&self, id: &str, now: Duration) -> bool {
        let last = self.dark.iter().find(|(known, _)| known == id);
        last.is_some_and(|(_, at)| now.saturating_sub(*at) < FORGOTTEN)
    }

    fn forget_dark_ones(&mut self, now: Duration) {
        let gone = |lit: &Lit| !lit.fade.is_on && !lit.fade.is_changing(LIGHT, now);
        for lit in self.lit.iter().filter(|lit| gone(lit)) {
            self.dark.retain(|(id, _)| *id != lit.id);
            self.dark.push((lit.id.clone(), now));
        }
        self.lit.retain(|lit| !gone(lit));
        self.dark
            .retain(|(_, at)| now.saturating_sub(*at) < FORGOTTEN);
    }
}

impl Lit {
    /// Packs after the first have a number behind the id. See [`crate::packs::Pack::light_id`].
    fn is_of(&self, product_id: &str) -> bool {
        self.id.strip_prefix(product_id).is_some_and(|rest| {
            let number = rest.strip_prefix(' ');
            rest.is_empty() || number.is_some_and(|number| number.parse::<usize>().is_ok())
        })
    }

    /// Whether an outline lies about where this one is on screen.
    fn is_near(&self, edge: &[Point], motion: &Motion) -> bool {
        let [x, y] = self.motion.of(middle_of(&self.edge));
        let [to_x, to_y] = motion.of(middle_of(edge));
        (to_x - x).hypot(to_y - y) <= LONGEST_JUMP
    }

    /// Starts from what is on screen now.
    fn reshape(&mut self, edge: Vec<Point>, motion: Motion, now: Duration) {
        let seen_from_there = self.motion.then(&motion.back());
        let shown = self.shape(false, now);
        self.before = shown.into_iter().map(|p| seen_from_there.of(p)).collect();
        self.edge = edge;
        self.motion = motion;
        self.reshaped = now;
    }

    fn shape(&self, is_calm: bool, now: Duration) -> Vec<Point> {
        let share = ease(passed(self.reshaped, RESHAPES, now));
        if is_calm || self.before.len() != self.edge.len() {
            return self.edge.clone();
        }
        let points = self.before.iter().zip(&self.edge);
        points
            .map(|([x, y], [to_x, to_y])| [x + (to_x - x) * share, y + (to_y - y) * share])
            .collect()
    }

    fn is_changing(&self, now: Duration) -> bool {
        let is_within = |start: Option<Duration>, length| {
            start.is_some_and(|start| now.saturating_sub(start) < length)
        };
        self.fade.is_changing(LIGHT, now)
            || is_within(Some(self.reshaped), RESHAPES)
            || is_within(self.found, FOUND)
            || is_within(self.added, TICK)
    }

    fn draw(&mut self, side: f32, is_calm: bool, now: Duration) -> Drawn {
        let most = (side - INSET).max(INSET);
        let shape = self.shape(is_calm, now);
        let line: Vec<Point> = shape
            .into_iter()
            .map(|p| self.motion.of(p).map(|v| (v * side).clamp(INSET, most)))
            .collect();
        self.dashes = if self.kind == Kind::Doubtful {
            dashes_for(&line, self.dashes)
        } else {
            0
        };
        let alpha = self.fade.at(LIGHT, now);
        let tick = self
            .added
            .and_then(|at| tick(&line, side, is_calm, at, now));
        let (line, outward) = if self.kind == Kind::Stranger {
            (corners(&line, side), Vec::new())
        } else {
            let outward = outward(&line);
            (line, outward)
        };
        let rings = if is_calm {
            Vec::new()
        } else {
            self.rings(&line, now)
        };
        Drawn {
            kind: self.kind,
            alpha,
            line,
            outward,
            dashes: self.dashes,
            rings,
            tick,
        }
    }

    fn rings(&self, line: &[Point], now: Duration) -> Vec<Ring> {
        let found = self.found.map(|at| passed(at, FOUND, now)).map(|share| {
            let away = FOUND_FROM * (1.0 - ease(share));
            Ring {
                line: grown(line, away + FOUND_WIDTH / 2.0),
                width: FOUND_WIDTH,
                alpha: ((1.0 - share) * 2.0).min(1.0),
            }
        });
        let added = self.added.map(|at| passed(at, ADDED, now)).map(|share| {
            let away = ADDED_FROM + ADDED_WAY * ease(share);
            Ring {
                line: grown(line, away + ADDED_WIDTH / 2.0),
                width: ADDED_WIDTH,
                alpha: 1.0 - share,
            }
        });
        let rings = found.into_iter().chain(added);
        rings.filter(|ring| ring.alpha > 0.0).collect()
    }
}

/// How long a change takes there and back, and how it goes.
#[derive(Clone, Copy)]
struct Pace {
    on: Duration,
    off: Duration,
    curve: fn(f32) -> f32,
}

const LIGHT: Pace = Pace {
    on: APPEARS,
    off: VANISHES,
    curve: ease,
};

const SURROUNDINGS: Pace = Pace {
    on: DIMS,
    off: BRIGHTENS,
    curve: |share| share * share * (3.0 - 2.0 * share),
};

/// Something on its way to being there, or to being gone.
#[derive(Default)]
struct Fade {
    is_on: bool,
    from: f32,
    since: Duration,
}

impl Fade {
    fn ended(is_on: bool) -> Self {
        Self {
            is_on,
            from: if is_on { 1.0 } else { 0.0 },
            since: Duration::ZERO,
        }
    }

    fn turn(&mut self, is_on: bool, pace: Pace, now: Duration) {
        if self.is_on != is_on {
            self.from = self.at(pace, now);
            self.since = now;
            self.is_on = is_on;
        }
    }

    fn at(&self, pace: Pace, now: Duration) -> f32 {
        let (to, length) = self.goal(pace);
        self.from + (to - self.from) * (pace.curve)(passed(self.since, length, now))
    }

    fn is_changing(&self, pace: Pace, now: Duration) -> bool {
        let (to, length) = self.goal(pace);
        (self.from - to).abs() > f32::EPSILON && now.saturating_sub(self.since) < length
    }

    fn goal(&self, pace: Pace) -> (f32, Duration) {
        if self.is_on {
            (1.0, pace.on)
        } else {
            (0.0, pace.off)
        }
    }
}

/// From 0 at the start to 1 at the end.
fn passed(start: Duration, length: Duration, now: Duration) -> f32 {
    (now.saturating_sub(start).as_secs_f32() / length.as_secs_f32()).min(1.0)
}

/// Larger by `away` on every side. Moving each point straight out would tangle the line where the
/// outline bends inwards.
fn grown(line: &[Point], away: f32) -> Vec<Point> {
    let (cos, sin) = lengthwise(line);
    let turned: Vec<Point> = line
        .iter()
        .map(|[x, y]| [cos * x + sin * y, cos * y - sin * x])
        .collect();
    let ([left, top], [right, bottom]) = limits(&turned);
    let stretch = |from: f32, to: f32| {
        let (middle, half) = (f32::midpoint(from, to), (to - from) / 2.0);
        move |v: f32| middle + (v - middle) * (1.0 + away / half.max(1.0))
    };
    let (across, down) = (stretch(left, right), stretch(top, bottom));
    turned
        .iter()
        .map(|[x, y]| [across(*x), down(*y)])
        .map(|[x, y]| [cos * x - sin * y, sin * x + cos * y])
        .collect()
}

/// The direction a shape is longest in, as cosine and sine. Straight across when it is about as long
/// in every direction.
fn lengthwise(line: &[Point]) -> (f32, f32) {
    const LEAST: f32 = 0.1;
    let [middle_x, middle_y] = middle_of(line);
    let (mut across, mut down, mut both) = (0.0, 0.0, 0.0);
    for [x, y] in line {
        let (x, y) = (x - middle_x, y - middle_y);
        (across, down, both) = (across + x * x, down + y * y, both + x * y);
    }
    let difference = across - down;
    if difference.hypot(2.0 * both) < LEAST * (across + down) {
        return (1.0, 0.0);
    }
    let (sin, cos) = ((2.0 * both).atan2(difference) / 2.0).sin_cos();
    (cos, sin)
}

fn middle_of(line: &[Point]) -> Point {
    let count = share_of(line.len().max(1));
    line.iter()
        .fold([0.0; 2], |[x, y], [next_x, next_y]| {
            [x + next_x, y + next_y]
        })
        .map(|v| v / count)
}

/// The upper left and the lower right corner of the box around these points.
fn limits(line: &[Point]) -> (Point, Point) {
    line.iter().fold(
        ([f32::MAX; 2], [f32::MIN; 2]),
        |([left, top], [right, bottom]), [x, y]| {
            ([left.min(*x), top.min(*y)], [right.max(*x), bottom.max(*y)])
        },
    )
}

/// Fast at first and slow in the end.
fn ease(share: f32) -> f32 {
    1.0 - (1.0 - share).powi(3)
}

/// As few dashes as will do. Keeps those from before while they nearly fit, or they would crawl.
fn dashes_for(line: &[Point], before: usize) -> usize {
    let around = line.iter().zip(line.iter().cycle().skip(1));
    let length: f32 = around
        .map(|([x, y], [next_x, next_y])| (next_x - x).hypot(next_y - y))
        .sum();
    let fitting = |longest: f32| {
        let fits = |count: &usize| length / share_of(*count) <= longest;
        let most = DASHES.last().copied().unwrap_or(1);
        DASHES.into_iter().find(fits).unwrap_or(most)
    };
    let nearly =
        fitting(LONGEST_DASH * (1.0 + DASH_SLACK))..=fitting(LONGEST_DASH * (1.0 - DASH_SLACK));
    if nearly.contains(&before) {
        before
    } else {
        fitting(LONGEST_DASH)
    }
}

/// Four corners around an outline. Each has three points, with the corner itself in the middle.
fn corners(line: &[Point], side: f32) -> Vec<Point> {
    let (first, last) = limits(line);
    let most = (side - INSET).max(INSET);
    let [left, top] = first.map(|v| (v - CORNER_GAP).max(INSET));
    let [right, bottom] = last.map(|v| (v + CORNER_GAP).min(most));
    let shorter = (right - left).min(bottom - top);
    let leg = CORNER_LEG.min(shorter * MOST_LEG);
    [
        ([left, top], [1.0, 1.0]),
        ([right, top], [-1.0, 1.0]),
        ([right, bottom], [-1.0, -1.0]),
        ([left, bottom], [1.0, -1.0]),
    ]
    .into_iter()
    .flat_map(|([x, y], [right, down])| [[x + right * leg, y], [x, y], [x, y + down * leg]])
    .collect()
}

/// On the upper right of an outline.
fn tick(line: &[Point], side: f32, is_calm: bool, start: Duration, now: Duration) -> Option<Tick> {
    let left = (start + TICK)
        .checked_sub(now)
        .filter(|left| !left.is_zero())?;
    let place = line
        .iter()
        .max_by(|a, b| (a[0] - a[1]).total_cmp(&(b[0] - b[1])))?;
    let grown = if is_calm {
        1.0
    } else {
        ease(passed(start, TICK_GROWS, now))
    };
    let vanishing = (left.as_secs_f32() / TICK_VANISHES.as_secs_f32()).min(1.0);
    Some(Tick {
        middle: place.map(|v| v.clamp(TICK_INSET, (side - TICK_INSET).max(TICK_INSET))),
        size: TICK_FROM + (1.0 - TICK_FROM) * grown,
        alpha: passed(start, TICK_APPEARS, now) * vanishing,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::outline::{OUTLINE_POINTS, in_equal_steps};

    const SIDE: f32 = 250.0;

    fn ms(at: u64) -> Duration {
        Duration::from_millis(at)
    }

    /// Goes round anticlockwise, like the edge of a mask.
    fn square(from: f32, to: f32) -> Vec<Point> {
        in_equal_steps(&[[from, from], [from, to], [to, to], [to, from]]).unwrap()
    }

    fn light(id: &str, kind: Kind) -> Vec<Light> {
        vec![Light {
            id: id.into(),
            kind,
            is_ragged: false,
            edge: square(0.3, 0.7),
        }]
    }

    fn at(id: &str, right: f32) -> [Place; 1] {
        [Place {
            id: id.into(),
            motion: Motion::shift([right, 0.0]),
            is_sure: true,
        }]
    }

    fn lit(id: &str, kind: Kind) -> Glow {
        let mut glow = Glow::default();
        glow.show(light(id, kind), false, &at(id, 0.0), ms(0));
        glow
    }

    fn alphas(drawing: &Drawing) -> Vec<f32> {
        drawing.lights.iter().map(|light| light.alpha).collect()
    }

    fn close(a: f32, b: f32) -> bool {
        (a - b).abs() < 1e-3
    }

    #[test]
    fn a_product_lights_up_and_the_rest_goes_dark() {
        let mut glow = lit("tea", Kind::Product);
        let start = glow.draw(SIDE, false, ms(0));
        assert!(close(start.dim, 0.0) && close(alphas(&start)[0], 0.0));
        assert_eq!(start.again_in, Some(ms(0)));
        glow.follow(&at("tea", 0.0), ms(400));
        let there = glow.draw(SIDE, false, ms(400));
        assert!(close(there.dim, DIM) && close(alphas(&there)[0], 1.0));
        assert_eq!(there.lights[0].line.len(), OUTLINE_POINTS);
        assert_eq!(there.again_in, Some(SILENCE));
    }

    #[test]
    fn only_a_product_darkens_the_rest() {
        for kind in [Kind::Doubtful, Kind::Stranger] {
            let mut glow = lit("", kind);
            let drawing = glow.draw(SIDE, false, ms(500));
            assert!(close(drawing.dim, 0.0));
            assert!(drawing.lights[0].rings.is_empty());
        }
    }

    #[test]
    fn the_rest_stays_lighter_while_the_light_may_be_wrong() {
        let dim_after = |change: &dyn Fn(&mut Glow)| {
            let mut glow = lit("tea", Kind::Product);
            glow.follow(&at("tea", 0.0), ms(500));
            change(&mut glow);
            glow.draw(SIDE, false, ms(900)).dim
        };
        assert!(close(dim_after(&|_| {}), DIM));
        let show = |glow: &mut Glow, is_ragged, is_crowded| {
            let lights = light("tea", Kind::Product).into_iter();
            let lights = lights.map(|light| Light { is_ragged, ..light });
            glow.show(lights.collect(), is_crowded, &at("tea", 0.0), ms(500));
        };
        assert!(close(
            dim_after(&|glow| show(glow, true, false)),
            DIM_IN_DOUBT
        ));
        assert!(close(
            dim_after(&|glow| show(glow, false, true)),
            DIM_IN_DOUBT
        ));
        let lost = |glow: &mut Glow| {
            let place = Place {
                is_sure: false,
                ..at("tea", 0.0).into_iter().next().unwrap()
            };
            glow.follow(&[place], ms(500));
        };
        assert!(close(dim_after(&lost), DIM_IN_DOUBT));

        let mut glow = lit("tea", Kind::Product);
        show(&mut glow, false, true);
        glow.follow(&at("tea", 0.0), ms(1500));
        glow.follow(&at("tea", 0.0), ms(2400));
        assert!(close(glow.draw(SIDE, false, ms(2700)).dim, DIM_IN_DOUBT));

        let mut glow = lit("tea", Kind::Product);
        lost(&mut glow);
        glow.follow(&at("tea", 0.0), ms(500) + CLEAR_AFTER);
        let later = glow.draw(SIDE, false, ms(500) + CLEAR_AFTER + DIMS);
        assert!(close(later.dim, DIM));
    }

    #[test]
    fn a_light_does_not_cross_the_counter() {
        for kind in [Kind::Product, Kind::Stranger] {
            let mut glow = lit("tea", kind);
            glow.draw(SIDE, false, ms(300));
            glow.show(light("tea", kind), false, &at("tea", 0.25), ms(300));
            for now in [300, 330, 360, 400] {
                let drawing = glow.draw(SIDE, false, ms(now));
                let left = |light: &Drawn| {
                    let all = light.line.iter().map(|[x, _]| *x);
                    all.fold(f32::MAX, f32::min)
                };
                let places: Vec<f32> = drawing.lights.iter().map(left).collect();
                let gap = if kind == Kind::Stranger {
                    CORNER_GAP
                } else {
                    0.0
                };
                assert!(close(places[0], 75.0 - gap) && close(places[1], 137.5 - gap));
                assert!(drawing.lights[1].rings.is_empty());
            }
            glow.follow(&at("tea", 0.25), ms(500));
            assert_eq!(alphas(&glow.draw(SIDE, false, ms(500))).len(), 1);
        }
    }

    #[test]
    fn a_ring_is_as_far_away_on_every_side() {
        let turned = |[x, y]: Point| [0.8 * x - 0.6 * y, 0.6 * x + 0.8 * y];
        let bottle = [[0.0, 0.0], [0.0, 180.0], [40.0, 180.0], [40.0, 0.0]];
        for line in [bottle.to_vec(), bottle.map(turned).to_vec()] {
            for ([x, y], [was_x, was_y]) in grown(&line, 10.0).iter().zip(&line) {
                let away = (x - was_x).hypot(y - was_y);
                assert!((away - 200.0_f32.sqrt()).abs() < 0.1, "{away}");
            }
        }
    }

    #[test]
    fn a_light_goes_with_its_thing() {
        let mut glow = lit("tea", Kind::Product);
        let left = |glow: &mut Glow, now| {
            let line = &glow.draw(SIDE, false, now).lights[0].line;
            line.iter().map(|[x, _]| *x).fold(f32::MAX, f32::min)
        };
        assert!(close(left(&mut glow, ms(200)), 75.0));
        glow.follow(&at("tea", 0.1), ms(210));
        assert!(close(left(&mut glow, ms(210)), 100.0));
        glow.follow(&at("tea", -0.9), ms(220));
        assert!(close(left(&mut glow, ms(220)), INSET));
    }

    #[test]
    fn a_new_shape_grows_out_of_what_is_on_screen() {
        let mut glow = lit("tea", Kind::Product);
        glow.follow(&at("tea", 0.1), ms(200));
        let before = glow.draw(SIDE, false, ms(200)).lights.remove(0).line;
        let larger = vec![Light {
            edge: square(0.38, 0.82),
            ..light("tea", Kind::Product).remove(0)
        }];
        glow.show(larger, false, &at("tea", 0.0), ms(200));
        let first = glow.draw(SIDE, false, ms(200)).lights.remove(0).line;
        for ([x, y], [was_x, was_y]) in first.iter().zip(&before) {
            assert!((x - was_x).abs() < 0.01 && (y - was_y).abs() < 0.01);
        }
        let right = |line: &[Point]| line.iter().map(|[x, _]| *x).fold(0.0, f32::max);
        let calm = glow.draw(SIDE, true, ms(200)).lights.remove(0).line;
        let last = glow.draw(SIDE, false, ms(320)).lights.remove(0).line;
        assert!(close(right(&calm), 205.0) && close(right(&last), 205.0));
    }

    #[test]
    fn what_is_left_out_fades_and_takes_the_dark_with_it() {
        let mut glow = lit("tea", Kind::Product);
        glow.draw(SIDE, false, ms(300));
        glow.follow(&[], ms(300));
        let fading = glow.draw(SIDE, false, ms(350));
        assert!(alphas(&fading)[0] < 0.7 && fading.dim > 0.4);
        assert!(!glow.is_dark());
        assert!(glow.draw(SIDE, false, ms(500)).lights.is_empty() && glow.is_dark());
        let dark = glow.draw(SIDE, false, ms(700));
        assert_eq!(dark, Drawing::default());
    }

    #[test]
    fn lights_go_out_when_the_camera_falls_silent() {
        let mut glow = lit("tea", Kind::Product);
        assert_eq!(glow.draw(SIDE, false, ms(600)).again_in, Some(ms(400)));
        glow.draw(SIDE, false, ms(1000));
        assert!(glow.draw(SIDE, false, ms(1200)).lights.is_empty());
    }

    #[test]
    fn a_ring_closes_in_once() {
        let mut glow = lit("tea", Kind::Product);
        let rings = |glow: &mut Glow, now| glow.draw(SIDE, false, now).lights[0].rings.clone();
        let first = rings(&mut glow, ms(0)).remove(0);
        let second = rings(&mut glow, ms(100)).remove(0);
        let left = |ring: &Ring| ring.line.iter().map(|p| p[0]).fold(f32::MAX, f32::min);
        assert!(left(&first) < left(&second) && left(&second) < 0.3 * SIDE);
        assert!(rings(&mut glow, ms(300)).is_empty());

        // It was only away for a moment.
        glow.follow(&[], ms(400));
        glow.draw(SIDE, false, ms(600));
        glow.show(light("tea", Kind::Product), false, &at("tea", 0.0), ms(700));
        assert!(rings(&mut glow, ms(700)).is_empty());

        glow.follow(&[], ms(800));
        glow.draw(SIDE, false, ms(1000));
        glow.show(
            light("tea", Kind::Product),
            false,
            &at("tea", 0.0),
            ms(3100),
        );
        assert_eq!(rings(&mut glow, ms(3100)).len(), 1);
    }

    #[test]
    fn an_added_product_gets_a_tick() {
        let mut glow = lit("tea", Kind::Product);
        glow.confirm("coffee", ms(400));
        assert_eq!(glow.draw(SIDE, false, ms(450)).lights[0].tick, None);
        glow.confirm("tea", ms(400));
        let drawn = glow.draw(SIDE, false, ms(600)).lights.remove(0);
        assert_eq!(drawn.rings.len(), 1);
        let tick = drawn.tick.unwrap();
        assert!(close(tick.size, 1.0) && close(tick.alpha, 1.0));
        let [x, y] = tick.middle;
        assert!((x - 175.0).abs() < 4.0 && (y - 75.0).abs() < 4.0, "{x} {y}");

        glow.follow(&at("tea", 0.0), ms(1000));
        assert_eq!(glow.draw(SIDE, false, ms(1300)).lights[0].tick, None);
    }

    #[test]
    fn every_pack_of_an_added_product_gets_a_tick() {
        for (id, is_ticked) in [("tea 1", true), ("tea 12", true), ("tea bags", false)] {
            let mut glow = lit(id, Kind::Product);
            glow.confirm("tea", ms(400));
            let tick = glow.draw(SIDE, false, ms(600)).lights.remove(0).tick;
            assert_eq!(tick.is_some(), is_ticked, "{id}");
        }
    }

    #[test]
    fn without_motion_only_the_tick_is_left() {
        let mut glow = lit("tea", Kind::Product);
        glow.confirm("tea", ms(0));
        let drawn = glow.draw(SIDE, true, ms(100)).lights.remove(0);
        assert!(drawn.rings.is_empty());
        assert!(drawn.tick.is_some_and(|tick| close(tick.size, 1.0)));
    }

    #[test]
    fn a_product_that_is_gone_is_not_confirmed() {
        let mut glow = lit("tea", Kind::Product);
        glow.follow(&[], ms(200));
        glow.confirm("tea", ms(210));
        assert_eq!(glow.draw(SIDE, false, ms(220)).lights[0].tick, None);
    }

    #[test]
    fn a_doubtful_thing_never_starts_out_as_a_product() {
        let mut glow = lit("", Kind::Stranger);
        glow.draw(SIDE, false, ms(300));
        glow.show(light("", Kind::Doubtful), false, &at("", 0.0), ms(300));
        let drawing = glow.draw(SIDE, false, ms(310));
        let kinds: Vec<Kind> = drawing.lights.iter().map(|l| l.kind).collect();
        assert_eq!(kinds, [Kind::Doubtful]);
        assert!(drawing.lights[0].dashes > 0 && alphas(&drawing)[0] < 0.5);
    }

    #[test]
    fn dashes_change_only_when_they_clearly_have_to() {
        let around = |length: f32| square(0.0, length / 4.0);
        assert_eq!(dashes_for(&around(400.0), 0), 16);
        assert_eq!(dashes_for(&around(490.0), 16), 16);
        assert_eq!(dashes_for(&around(540.0), 16), 24);
        assert_eq!(dashes_for(&around(470.0), 24), 24);
        assert_eq!(dashes_for(&around(420.0), 24), 16);
        assert_eq!(dashes_for(&around(9000.0), 0), 36);
        assert!(DASHES.iter().all(|n| OUTLINE_POINTS.is_multiple_of(*n)));
    }

    #[test]
    fn a_stranger_gets_four_corners() {
        let mut glow = lit("", Kind::Stranger);
        let line = glow.draw(SIDE, false, ms(500)).lights.remove(0).line;
        assert_eq!(line.len(), 12);
        let [x, y] = line[1];
        assert!(close(x, 75.0 - CORNER_GAP) && close(y, 75.0 - CORNER_GAP));
    }
}
