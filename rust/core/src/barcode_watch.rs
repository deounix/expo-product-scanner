use crate::{Barcode, mask::Point};

/// Seconds without a code before it counts as gone.
const GONE_AFTER: f64 = 1.0;

/// Another code takes over when it is this much closer to the middle than the one on show. With two
/// codes about equally far from it, the card would jump between them as the hand shakes.
const CLEARLY_CLOSER: f32 = 0.5;

/// A barcode in a frame, with its middle in shares of the guide square.
#[derive(Clone, Debug, PartialEq)]
pub struct CodeInFrame {
    pub code: Barcode,
    pub middle: Point,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reading {
    /// Quick, and quiet about codes the user turned down.
    Scan,
    /// For the barcode of a product. A misread one would stay wrong, so two frames have to agree.
    Lesson,
}

/// Picks the barcode the user points at, and reports it once.
#[derive(Debug, Default)]
pub struct BarcodeWatch {
    /// The one reported last is at the end.
    in_view: Vec<InView>,
    on_show: Option<Barcode>,
    /// Reported if the next frame agrees.
    next: Option<Barcode>,
    last_frame: f64,
}

#[derive(Debug)]
struct InView {
    code: Barcode,
    seen_at: f64,
    standing: Standing,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Standing {
    New,
    Reported,
    Skipped,
}

impl BarcodeWatch {
    /// Takes every code of a frame, and when that was in seconds.
    pub fn read(
        &mut self,
        codes: impl IntoIterator<Item = CodeInFrame>,
        now: f64,
        reading: Reading,
    ) -> Option<Barcode> {
        let codes = from_the_middle(codes);
        self.remember(&codes, now);
        let open: Vec<_> = codes
            .into_iter()
            .filter(|(code, _)| reading == Reading::Lesson || !self.is_skipped(code))
            .collect();
        let expected = self.next.take();
        let (code, one_is_enough) = self.wanted(&open, reading)?;
        if !one_is_enough && expected.as_ref() != Some(&code) {
            self.next = Some(code);
            return None;
        }
        self.mark(&code, Standing::Reported);
        self.on_show = Some(code.clone());
        Some(code)
    }

    /// Stays quiet about a code until it has been out of view.
    pub fn skip(&mut self, code: &Barcode) {
        self.mark(code, Standing::Skipped);
        self.on_show.take_if(|on_show| on_show == code);
    }

    /// Lets the codes in view be reported again, except for skipped ones.
    pub fn scan_next(&mut self) {
        self.on_show = None;
        self.next = None;
    }

    /// A code in view is certain, so what the camera makes of the looks should wait.
    #[must_use]
    pub fn is_code_in_view(&self) -> bool {
        let mut standings = self.in_view.iter().map(|known| known.standing);
        standings.any(|standing| standing != Standing::Skipped)
    }

    /// The code to report, and whether one frame is enough for it.
    fn wanted(&self, codes: &[(Barcode, f32)], reading: Reading) -> Option<(Barcode, bool)> {
        let (central, distance) = codes.first()?;
        if let Some(on_show) = &self.on_show {
            let shown = codes.iter().find(|(code, _)| code == on_show);
            let takes_over = shown.is_none_or(|(_, own)| *distance < own * CLEARLY_CLOSER);
            return takes_over.then(|| (central.clone(), false));
        }
        if reading == Reading::Lesson {
            return Some((central.clone(), false));
        }
        // After a scan the code beside the last one goes first, also if this frame missed it.
        if self
            .in_view
            .iter()
            .any(|known| known.standing == Standing::New)
        {
            let (new, _) = codes.iter().find(|(code, _)| self.is_new(code))?;
            let is_alone = self.in_view.iter().all(|k| k.standing == Standing::New);
            return Some((new.clone(), is_alone));
        }
        let mut latest = self.in_view.iter().rev().map(|known| &known.code);
        let again = latest.find(|known| codes.iter().any(|(code, _)| code == *known))?;
        Some((again.clone(), true))
    }

    fn remember(&mut self, codes: &[(Barcode, f32)], now: f64) {
        // The camera was off. What was skipped may still lie there.
        if now - self.last_frame >= GONE_AFTER {
            let skipped = self
                .in_view
                .iter_mut()
                .filter(|k| k.standing == Standing::Skipped);
            skipped.for_each(|known| known.seen_at = now);
        }
        self.last_frame = now;
        self.in_view
            .retain(|known| now - known.seen_at < GONE_AFTER);
        for (code, _) in codes {
            match self.in_view.iter_mut().find(|known| known.code == *code) {
                Some(known) => known.seen_at = now,
                None => self.in_view.push(InView {
                    code: code.clone(),
                    seen_at: now,
                    standing: Standing::New,
                }),
            }
        }
        let in_view = &self.in_view;
        self.on_show
            .take_if(|on_show| !in_view.iter().any(|known| known.code == *on_show));
    }

    fn mark(&mut self, code: &Barcode, standing: Standing) {
        let seen_at = self
            .in_view
            .iter()
            .find(|known| known.code == *code)
            .map_or(self.last_frame, |known| known.seen_at);
        self.in_view.retain(|known| known.code != *code);
        self.in_view.push(InView {
            code: code.clone(),
            seen_at,
            standing,
        });
    }

    fn standing(&self, code: &Barcode) -> Option<Standing> {
        let known = self.in_view.iter().find(|known| known.code == *code)?;
        Some(known.standing)
    }

    fn is_skipped(&self, code: &Barcode) -> bool {
        self.standing(code) == Some(Standing::Skipped)
    }

    fn is_new(&self, code: &Barcode) -> bool {
        self.standing(code) == Some(Standing::New)
    }
}

/// The codes whose middle is in the square, each once, the most central first.
fn from_the_middle(codes: impl IntoIterator<Item = CodeInFrame>) -> Vec<(Barcode, f32)> {
    let mut inside: Vec<(Barcode, f32)> = codes
        .into_iter()
        .filter(|code| code.middle.iter().all(|at| (0.0..=1.0).contains(at)))
        .map(
            |CodeInFrame {
                 code,
                 middle: [x, y],
             }| (code, (x - 0.5).hypot(y - 0.5)),
        )
        .collect();
    inside.sort_by(|(_, a), (_, b)| a.total_cmp(b));
    let mut codes: Vec<(Barcode, f32)> = Vec::new();
    for (code, distance) in inside {
        if codes.iter().all(|(known, _)| *known != code) {
            codes.push((code, distance));
        }
    }
    codes
}

#[cfg(test)]
mod tests {
    use super::*;

    const COLA: &str = "4006381333931";
    const MILK: &str = "73513537";
    const TEA: &str = "0036000291452";
    const FRAME: f64 = 0.05;

    /// A camera that reads a frame every 50 ms.
    #[derive(Default)]
    struct Camera {
        watch: BarcodeWatch,
        now: f64,
    }

    impl Camera {
        /// Each code with how far it lies to the right of the middle.
        fn frame(&mut self, codes: &[(&str, f32)]) -> Option<String> {
            self.now += FRAME;
            let codes = codes.iter().map(|(code, right)| at(code, 0.5 + right, 0.5));
            let news = self.watch.read(codes, self.now, Reading::Scan)?;
            Some(news.to_string())
        }

        fn frames(&mut self, count: usize, codes: &[(&str, f32)]) -> Vec<String> {
            (0..count).filter_map(|_| self.frame(codes)).collect()
        }

        fn skip(&mut self, code: &str) {
            self.watch.skip(&Barcode::parse(code).unwrap());
        }
    }

    fn at(code: &str, x: f32, y: f32) -> CodeInFrame {
        CodeInFrame {
            code: Barcode::parse(code).unwrap(),
            middle: [x, y],
        }
    }

    #[test]
    fn a_code_is_reported_once_while_it_stays() {
        let mut camera = Camera::default();
        assert_eq!(camera.frames(1, &[(COLA, 0.0)]), [COLA]);
        assert_eq!(camera.frames(5, &[]), [""; 0]);
        assert_eq!(camera.frames(200, &[(COLA, 0.1)]), [""; 0]);
        camera.frames(21, &[]);
        assert_eq!(camera.frames(3, &[(COLA, 0.0)]), [COLA]);
    }

    #[test]
    fn a_code_outside_the_square_is_not_there() {
        let mut watch = BarcodeWatch::default();
        for (x, y) in [(-0.01, 0.5), (1.01, 0.5), (0.5, -0.01), (0.5, 1.01)] {
            assert_eq!(watch.read([at(COLA, x, y)], 0.0, Reading::Scan), None);
        }
        assert!(!watch.is_code_in_view());
        assert!(
            watch
                .read([at(COLA, 1.0, 0.0)], 0.0, Reading::Scan)
                .is_some()
        );
        assert!(watch.is_code_in_view());
    }

    #[test]
    fn the_most_central_of_two_goes_first_and_the_other_after_the_sale() {
        let mut camera = Camera::default();
        let both = [(MILK, 0.3), (COLA, 0.2)];
        assert_eq!(camera.frames(20, &both), [COLA]);
        camera.watch.scan_next();
        assert_eq!(camera.frame(&[(COLA, 0.2)]), None);
        assert_eq!(camera.frames(20, &both), [MILK]);
        camera.watch.scan_next();
        assert_eq!(camera.frames(20, &both), [MILK]);
    }

    #[test]
    fn a_shaking_hand_does_not_change_the_code_on_show() {
        let mut camera = Camera::default();
        camera.frame(&[(COLA, 0.2), (MILK, -0.25)]);
        for _ in 0..50 {
            assert_eq!(camera.frame(&[(COLA, 0.25), (MILK, -0.2)]), None);
            assert_eq!(camera.frame(&[(COLA, 0.2), (MILK, -0.25)]), None);
        }
    }

    #[test]
    fn aiming_at_another_code_changes_it_on_the_second_frame_and_back_again() {
        let mut camera = Camera::default();
        camera.frame(&[(COLA, 0.0), (MILK, 0.4)]);
        assert_eq!(camera.frame(&[(COLA, -0.4), (MILK, 0.0)]), None);
        assert_eq!(camera.frame(&[(COLA, 0.0), (MILK, 0.4)]), None);
        assert_eq!(camera.frames(1, &[(COLA, -0.4), (MILK, 0.1)]), [""; 0]);
        assert_eq!(camera.frames(9, &[(COLA, -0.4), (MILK, 0.1)]), [MILK]);
        assert_eq!(camera.frames(9, &[(COLA, 0.1), (MILK, 0.4)]), [COLA]);
    }

    #[test]
    fn a_code_that_takes_the_place_of_another_needs_two_frames() {
        let mut camera = Camera::default();
        camera.frame(&[(COLA, 0.0)]);
        // Misread once.
        assert_eq!(camera.frame(&[(TEA, 0.0)]), None);
        assert_eq!(camera.frames(9, &[(COLA, 0.0)]), [""; 0]);
        assert_eq!(camera.frames(2, &[(MILK, 0.3)]), [MILK]);
    }

    #[test]
    fn a_skipped_code_stays_quiet_until_it_was_away_for_a_second() {
        let mut camera = Camera::default();
        camera.frame(&[(COLA, 0.0)]);
        camera.skip(COLA);
        camera.watch.scan_next();
        assert_eq!(camera.frames(100, &[(COLA, 0.0)]), [""; 0]);
        assert!(!camera.watch.is_code_in_view());
        camera.frames(10, &[]);
        assert_eq!(camera.frame(&[(COLA, 0.0)]), None);
        camera.frames(21, &[]);
        assert_eq!(camera.frames(3, &[(COLA, 0.0)]), [COLA]);
    }

    #[test]
    fn a_skipped_code_does_not_hide_the_one_beside_it() {
        let mut camera = Camera::default();
        let both = [(COLA, 0.0), (MILK, 0.4)];
        camera.frame(&both);
        camera.skip(COLA);
        assert_eq!(camera.frames(9, &both), [MILK]);
    }

    #[test]
    fn a_skipped_code_is_still_quiet_when_the_camera_comes_back() {
        let mut camera = Camera::default();
        camera.frame(&[(COLA, 0.0)]);
        camera.skip(COLA);
        camera.now += 20.0;
        camera.watch.scan_next();
        assert_eq!(camera.frames(3, &[]), [""; 0]);
        assert_eq!(camera.frames(3, &[(COLA, 0.0)]), [""; 0]);
        assert_eq!(camera.frames(3, &[(MILK, 0.0)]), [MILK]);
    }

    #[test]
    fn a_lesson_wants_two_frames_and_takes_a_skipped_code() {
        let mut watch = BarcodeWatch::default();
        watch.skip(&Barcode::parse(COLA).unwrap());
        let mut news = Vec::new();
        for (code, now) in [(TEA, 0.1), (COLA, 0.2), (COLA, 0.3), (COLA, 0.4)] {
            news.extend(watch.read([at(code, 0.5, 0.5)], now, Reading::Lesson));
        }
        assert_eq!(
            news.iter().map(Barcode::to_string).collect::<Vec<_>>(),
            [COLA]
        );
    }
}
