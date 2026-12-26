use std::collections::VecDeque;

use crate::{
    Embedding, Mask, Square,
    search::{CloseUp, LEAST},
};

/// Two outlines more alike than this show the same thing.
const SAME_THING: f32 = 0.5;

/// Outlines of two packs side by side may run into each other by this share of the smaller one.
const TOUCHING: f32 = 0.25;

/// The nearer of two packs looks larger. With a greater difference one of them is only a part.
const SAME_SIZE: f32 = 0.65;

/// Two outlines of one pack hardly differ more than this.
const SAME_OUTLINE: f32 = 0.7;

/// How much a pack may grow from look to look while the phone comes closer.
const GROWTH: f32 = 1.05;

/// A pack is still there while this much of its place is taken by something.
const STILL_COVERED: f32 = 0.6;

/// A thing lies within an outline that takes in this much of it.
const WITHIN: f32 = 0.8;

/// How much less like the product one pack may look than two of them taken together.
const LESS_ALIKE: f32 = 0.03;

/// An outline that shows some packs as one may give way to that of one pack, if that is no smaller
/// than this share of it. A smaller one may be a picture printed on the pack.
const ONE_OF_SOME: f32 = 0.4;

/// Looks that have to show a pack before it is counted. One may see a pack twice as the phone moves.
const TO_COUNT: usize = 2;

/// Looks at the whole square before an outline is checked again for a second pack.
const UNCHECKED: usize = 5;

/// The last looks at a pack that are averaged to compare it with the others.
const COMPARED: usize = 30;

/// A pack that counts already may look this much less like the others before it no longer does.
const COUNTS_ON: f32 = 0.05;

/// How much of a pack's length a look at one end of it takes in.
const AN_END: f32 = 0.65;

/// Looks at the whole square without a pack before it is forgotten, if no closer one told sooner.
const MOST_MISSED: usize = 3;

/// Closer looks without a pack before it is forgotten.
const PATIENCE: usize = 2;

/// One pack of a product as a look outlined it.
#[derive(Clone, Debug)]
pub struct Outlined {
    pub mask: Mask,
    /// How much it looks like the product.
    pub score: f32,
    pub embedding: Embedding,
}

/// What tells a pack of the product from an untaught flavour of it that lies beside one.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SameProduct {
    /// Packs that show the same side look more alike than this, averaged over some looks.
    pub alike: f32,
    /// One that looks this much like the product counts whatever the others look like. It may lie on
    /// another side.
    pub score: f32,
}

#[derive(Clone, Debug)]
pub struct Pack {
    pub mask: Mask,
    score: f32,
    /// What the last looks that named it saw, and how much each looked like the product.
    seen: VecDeque<(Embedding, f32)>,
    is_counted: bool,
    /// Tells its light from those of the other packs.
    number: usize,
    /// Looks that named it.
    named: usize,
    /// Looks in a row at the whole square that saw something here, but not what.
    pub unnamed: usize,
    /// Looks in a row without anything here.
    missed: usize,
    /// Closer looks that found something else here since one last told what it is.
    denied: usize,
    /// How much of the square it takes up. An outline of another size shows a part of it, or more.
    cover: f32,
    /// How often a closer look had the chance to tell that this is two of them.
    checks: usize,
    /// Looks at the whole square since the last such chance.
    unchecked: usize,
}

/// What the last looks at a pack saw, taken together.
struct Averaged {
    /// Of the pack.
    number: usize,
    look: Option<Embedding>,
    score: f32,
    /// How much less it needs to count.
    less: f32,
}

/// All packs of one product, each at its own place.
#[derive(Clone, Debug, Default)]
pub struct Packs(Vec<Pack>);

impl Pack {
    /// Where to look for a second pack in this outline, once in a while: at all of it, then at one end
    /// and at the other.
    pub fn check(&self) -> Option<CloseUp> {
        if self.unchecked < UNCHECKED {
            return None;
        }
        let side = self.mask.surroundings(1.0)?.side * AN_END;
        let end = self.mask.end(side)?;
        let square = match self.checks % 3 {
            0 => return CloseUp::of(&self.mask),
            1 => end,
            _ => {
                let ([x, y], _) = self.mask.middle_and_reach()?;
                let across =
                    |start: f32, middle: f32| (2.0 * middle - start - side).clamp(0.0, 1.0 - side);
                Square {
                    x: across(end.x, x),
                    y: across(end.y, y),
                    side,
                }
            }
        };
        Some(CloseUp::at(square.at_least(LEAST)))
    }

    /// Whether the last look at the whole square was the first to show it. The next one tells more
    /// than a closer look.
    pub fn is_new(&self) -> bool {
        self.named < TO_COUNT && self.unnamed == 0 && self.missed == 0
    }

    /// Whether the last look at the whole square saw nothing where it was.
    pub fn is_missed(&self) -> bool {
        self.missed > 0
    }

    pub fn light_id(&self, product_id: &str) -> String {
        if self.number == 0 {
            product_id.to_owned()
        } else {
            format!("{product_id} {}", self.number)
        }
    }

    /// Takes the new outline, unless it shows only a part of the pack or something else with it.
    fn name(&mut self, outlined: &Outlined) {
        let cover = outlined.mask.cover();
        let range = self.cover / GROWTH..=self.cover * GROWTH;
        if are_alike_in_size(cover, self.cover, SAME_OUTLINE) {
            self.mask.clone_from(&outlined.mask);
            self.score = outlined.score;
        }
        self.cover = cover.clamp(*range.start(), *range.end());
        self.stay(outlined);
    }

    /// The same pack after the phone or the pack has moved.
    fn move_to(&mut self, outlined: &Outlined) {
        self.mask.clone_from(&outlined.mask);
        self.score = outlined.score;
        self.cover = outlined.mask.cover();
        self.stay(outlined);
    }

    fn stay(&mut self, outlined: &Outlined) {
        self.seen
            .push_back((outlined.embedding.clone(), outlined.score));
        if self.seen.len() > COMPARED {
            self.seen.pop_front();
        }
        self.named += 1;
        self.unnamed = 0;
        self.missed = 0;
        self.denied = 0;
    }

    fn averaged(&self) -> Averaged {
        #[allow(clippy::cast_precision_loss)]
        let looks = self.seen.len() as f32;
        Averaged {
            number: self.number,
            look: Embedding::mean(self.seen.iter().map(|(look, _)| look)).ok(),
            score: self.seen.iter().map(|(_, score)| score).sum::<f32>() / looks,
            less: if self.is_counted { COUNTS_ON } else { 0.0 },
        }
    }
}

impl Averaged {
    fn is_same(&self, counted: &[Self], same: SameProduct) -> bool {
        let is_alike = |other: &Self| match (&self.look, &other.look) {
            (Some(own), Some(other)) => own.cosine(other) >= same.alike - self.less,
            _ => false,
        };
        self.score >= same.score - self.less || counted.iter().any(is_alike)
    }
}

impl Packs {
    pub fn of(outlined: &[Outlined]) -> Self {
        let mut packs = Self::default();
        for one in outlined {
            packs.add(one);
        }
        packs
    }

    /// The packs that are certain, or else the first one.
    pub fn counted(&self) -> impl Iterator<Item = &Pack> {
        let is_any = self.iter().any(|pack| pack.is_counted);
        let first = self.0.first().filter(|_| !is_any);
        let counted = self.iter().filter(|pack| pack.is_counted);
        first.into_iter().chain(counted)
    }

    /// Decides which packs count: the one most like the product, and others that more than one look
    /// showed and that look the same as one that counts.
    pub fn count(&mut self, same: SameProduct) {
        let shown = self.iter().filter(|pack| pack.named >= TO_COUNT);
        let mut open: Vec<Averaged> = shown.map(Pack::averaged).collect();
        open.sort_by(|a, b| b.score.total_cmp(&a.score));
        let mut counted: Vec<Averaged> = Vec::new();
        while let Some(next) = open
            .iter()
            .position(|one| counted.is_empty() || one.is_same(&counted, same))
        {
            counted.push(open.remove(next));
        }
        for pack in &mut self.0 {
            pack.is_counted = counted.iter().any(|one| one.number == pack.number);
        }
    }

    pub fn len(&self) -> usize {
        self.0.len()
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// Longest known first.
    pub fn iter(&self) -> impl Iterator<Item = &Pack> {
        self.0.iter()
    }

    pub fn masks(&self) -> impl Iterator<Item = &Mask> {
        self.0.iter().map(|pack| &pack.mask)
    }

    pub fn lie_at(&self, mask: &Mask) -> bool {
        self.masks().any(|known| known.overlap(mask) > SAME_THING)
    }

    /// Takes the packs that a look at the whole square named. `taken` is where it saw anything. A pack
    /// that it saw only together with another one stays.
    pub fn see(&mut self, named: &[Outlined], taken: Option<&Mask>) {
        let (is_named, new) = self.match_up(named);
        self.0.iter_mut().for_each(|pack| pack.unchecked += 1);
        let mut rest = taken.cloned();
        for (pack, _) in self.0.iter().zip(&is_named).filter(|(_, n)| **n) {
            rest = rest.map(|rest| rest.without(&pack.mask));
        }
        for (pack, _) in self.0.iter_mut().zip(is_named).filter(|(_, n)| !*n) {
            if is_covered(&pack.mask, rest.as_ref()) {
                pack.unnamed += 1;
                pack.missed = 0;
            } else {
                pack.missed += 1;
            }
        }
        for one in new {
            if !self.move_one(one, Pack::is_missed) {
                self.add(one);
            }
        }
        self.0.retain(|pack| pack.missed < MOST_MISSED);
        self.drop_shared();
    }

    /// Finds the packs that these outlines show. Returns which ones, and the outlines of others.
    fn match_up<'a>(&mut self, named: &'a [Outlined]) -> (Vec<bool>, Vec<&'a Outlined>) {
        let mut is_named = vec![false; self.0.len()];
        let mut new = Vec::new();
        for one in named {
            let within = self
                .masks()
                .filter(|mask| mask.share_on(&one.mask) >= WITHIN);
            if within.count() > 1 {
                continue;
            }
            let mut free = self.0.iter_mut().zip(&mut is_named).filter(|(_, n)| !**n);
            if let Some((pack, is_named)) = free.find(|(p, _)| is_same_pack(&p.mask, &one.mask)) {
                pack.name(one);
                *is_named = true;
            } else {
                new.push(one);
            }
        }
        (is_named, new)
    }

    /// Something at a new place is most likely a pack that is gone from its old one. Returns whether
    /// there was such a pack.
    fn move_one(&mut self, one: &Outlined, is_gone: impl Fn(&Pack) -> bool) -> bool {
        let is_free = |pack: &Pack| is_gone(pack) || is_another_pack(&pack.mask, &one.mask);
        if !self.0.iter().all(is_free) {
            return false;
        }
        let Some((middle, _)) = one.mask.middle_and_reach() else {
            return false;
        };
        let away = |pack: &Pack| {
            let place = pack.mask.middle_and_reach();
            place.map_or(f32::MAX, |([x, y], _)| (x - middle[0]).hypot(y - middle[1]))
        };
        let gone = self.0.iter_mut().filter(|pack| is_gone(pack));
        let nearest = gone.min_by(|a, b| away(a).total_cmp(&away(b)));
        nearest.map(|pack| pack.move_to(one)).is_some()
    }

    /// Nothing lies where others do. Such a pack was seen before the phone or the packs moved.
    fn drop_shared(&mut self) {
        let is_shared = |(at, pack): &(usize, &Pack)| {
            let others = self.0.iter().enumerate().filter(|(other, _)| other != at);
            let others = others.map(|(_, other)| other.mask.clone());
            let all = others.reduce(|all, mask| all.joined(&mask));
            all.is_some_and(|all| pack.mask.share_on(&all) > SAME_THING)
        };
        let shared = self.0.iter().enumerate().filter(is_shared);
        if let Some((at, _)) = shared.max_by_key(|(_, pack)| (pack.unnamed, pack.number)) {
            self.0.remove(at);
            self.drop_shared();
        }
    }

    /// Takes the packs that one closer look named. `shown` is where it saw anything.
    pub fn see_close(
        &mut self,
        named: &[Outlined],
        shown: &[&Mask],
        square: Square,
        taken: Option<&Mask>,
    ) {
        let is_known = |one: &Outlined| self.masks().any(|mask| mask.lies_on(&one.mask));
        let shows_known = named.iter().any(is_known);
        for one in named {
            let mut known = self.0.iter_mut();
            if let Some(pack) = known.find(|pack| pack.mask.lies_on(&one.mask)) {
                let is_exact = one.score >= pack.score - LESS_ALIKE;
                let share = one.mask.cover() / pack.mask.cover();
                let within = named
                    .iter()
                    .filter(|n| n.mask.share_on(&pack.mask) >= WITHIN);
                let is_one_of_some = share >= ONE_OF_SOME || within.count() > 1;
                if is_exact && share < 1.0 && is_one_of_some {
                    pack.move_to(one);
                } else {
                    pack.name(one);
                }
                continue;
            }
            let is_gone = |pack: &Pack| pack.mask.is_in(square) && !is_shown(&pack.mask, shown);
            if !self.move_one(one, is_gone) && (shows_known || is_covered(&one.mask, taken)) {
                self.add(one);
            }
        }
    }

    /// Takes outlines from a closer look that still look like the product, though not enough to count
    /// more of them.
    pub fn confirm(&mut self, still: &[Outlined]) {
        for one in still {
            let mut packs = self.0.iter_mut();
            if let Some(pack) = packs.find(|pack| pack.mask.lies_on(&one.mask)) {
                pack.name(one);
            }
        }
    }

    /// A closer look at that part tells whether a pack there is really two.
    pub fn check(&mut self, square: Square) {
        for pack in &mut self.0 {
            let is_asked = pack.check().is_some_and(|check| check.square == square);
            if is_asked || pack.mask.is_in(square) && pack.checks == 0 {
                pack.checks += 1;
                pack.unchecked = 0;
            }
        }
    }

    /// A closer look at that part saw nothing of the product but `still`.
    pub fn deny(&mut self, square: Square, still: &[&Mask]) {
        let is_denied = |pack: &&mut Pack| pack.mask.is_in(square) && !is_shown(&pack.mask, still);
        self.0
            .iter_mut()
            .filter(is_denied)
            .for_each(|pack| pack.denied += 1);
        let is_gone = |pack: &Pack| pack.denied > 0 && pack.is_missed() || pack.denied >= PATIENCE;
        self.0.retain(|pack| !is_gone(pack));
    }

    /// Moves the packs along with these outlines.
    pub fn follow<'a>(&mut self, masks: impl Iterator<Item = &'a Mask>) {
        let masks: Vec<&Mask> = masks.collect();
        for pack in &mut self.0 {
            if let Some(mask) = masks.iter().find(|mask| is_same_pack(&pack.mask, mask)) {
                pack.mask.clone_from(mask);
            }
        }
    }

    /// Whether a look at the whole square saw something where at least one of them lies.
    pub fn are_on(&self, taken: Option<&Mask>) -> bool {
        self.masks().any(|mask| is_covered(mask, taken))
    }

    /// Whether this may show one of them, alone or together with others.
    pub fn lie_on(&self, mask: &Mask) -> bool {
        let mut known = self.masks();
        known.any(|known| is_same_pack(known, mask) || known.share_on(mask) >= WITHIN)
    }

    /// Adds one more, unless the outline may be a part of one that is already there.
    fn add(&mut self, outlined: &Outlined) {
        if !self
            .masks()
            .all(|mask| is_another_pack(mask, &outlined.mask))
        {
            return;
        }
        let is_free = |number: &usize| self.0.iter().all(|pack| pack.number != *number);
        let number = (0..=self.0.len()).find(is_free).unwrap_or(self.0.len());
        self.0.push(Pack {
            mask: outlined.mask.clone(),
            score: outlined.score,
            seen: VecDeque::from([(outlined.embedding.clone(), outlined.score)]),
            is_counted: false,
            number,
            named: 1,
            unnamed: 0,
            missed: 0,
            denied: 0,
            cover: outlined.mask.cover(),
            checks: 0,
            unchecked: UNCHECKED,
        });
    }
}

/// Takes the outlines of one product in a look, best first, and leaves one for each pack. What other
/// products take up is cut out of them.
pub fn first_of_each(outlined: &[Outlined], others: &[Mask]) -> Vec<Outlined> {
    let is_two = |one: &Outlined| {
        let parts = outlined.iter().filter(|part| {
            part.score >= one.score - LESS_ALIKE
                && part.mask.cover() < SAME_OUTLINE * one.mask.cover()
                && part.mask.share_on(&one.mask) >= WITHIN
        });
        let parts: Vec<&Outlined> = parts.collect();
        let mut pairs = parts.iter().flat_map(|a| parts.iter().map(move |b| (a, b)));
        pairs.any(|(a, b)| is_another_pack(&a.mask, &b.mask))
    };
    let mut packs: Vec<Outlined> = Vec::new();
    for one in outlined.iter().filter(|one| !is_two(one)) {
        if packs
            .iter()
            .all(|pack| is_another_pack(&pack.mask, &one.mask))
        {
            packs.push(one.clone());
        }
    }
    for pack in &mut packs {
        let is_part = |other: &&Mask| {
            other.share_on(&pack.mask) >= WITHIN && other.cover() < WITHIN * pack.mask.cover()
        };
        let parts = others.iter().filter(is_part);
        pack.mask = parts.fold(pack.mask.clone(), |rest, other| rest.without(other));
    }
    packs
}

fn is_covered(mask: &Mask, taken: Option<&Mask>) -> bool {
    taken.is_some_and(|taken| mask.share_on(taken) >= STILL_COVERED)
}

fn is_shown(mask: &Mask, shown: &[&Mask]) -> bool {
    shown.iter().any(|shown| shown.lies_on(mask))
}

/// Whether both outline the same pack, which may have moved a little.
fn is_same_pack(a: &Mask, b: &Mask) -> bool {
    a.overlap(b) > SAME_THING || a.lies_on(b) && are_alike(a, b, SAME_OUTLINE)
}

fn is_another_pack(a: &Mask, b: &Mask) -> bool {
    a.share_on(b).max(b.share_on(a)) <= TOUCHING && are_alike(a, b, SAME_SIZE)
}

fn are_alike(a: &Mask, b: &Mask, least: f32) -> bool {
    are_alike_in_size(a.cover(), b.cover(), least)
}

fn are_alike_in_size(a: f32, b: f32, least: f32) -> bool {
    a.min(b) >= least * a.max(b)
}

#[cfg(test)]
mod tests {
    use std::ops::Range;

    use super::*;

    const SIDE: usize = 20;

    fn mask(columns: Range<usize>, rows: Range<usize>) -> Mask {
        let is_on = |at: usize| columns.contains(&(at % SIDE)) && rows.contains(&(at / SIDE));
        let values = (0..SIDE * SIDE).map(|at| if is_on(at) { 1.0 } else { 0.0 });
        Mask::new(values.collect()).unwrap()
    }

    fn pack(columns: Range<usize>) -> Outlined {
        likely(columns, 0.9)
    }

    fn likely(columns: Range<usize>, score: f32) -> Outlined {
        Outlined {
            mask: mask(columns, 5..15),
            score,
            embedding: Embedding::new(vec![1.0, 0.0]).unwrap(),
        }
    }

    fn all(packs: &[Outlined]) -> Mask {
        let masks = packs.iter().map(|pack| pack.mask.clone());
        masks.reduce(|all, mask| all.joined(&mask)).unwrap()
    }

    fn part(x: f32, side: f32) -> Square {
        Square { x, y: 0.25, side }
    }

    #[test]
    fn packs_that_touch_are_counted_one_by_one() {
        let row = [pack(0..5), pack(5..10), pack(10..15), pack(15..20)];
        assert_eq!(first_of_each(&row, &[]).len(), 4);
    }

    #[test]
    fn two_outlines_of_one_pack_are_one_pack() {
        let twice = [pack(2..10), pack(3..10), pack(2..5)];
        assert_eq!(first_of_each(&twice, &[]).len(), 1);
    }

    #[test]
    fn an_outline_around_two_packs_gives_way_to_theirs() {
        let packs = [likely(2..12, 0.92), likely(2..7, 0.9), likely(7..12, 0.9)];
        let first = first_of_each(&packs, &[]);
        assert_eq!(first.len(), 2);
        assert!(first.iter().all(|pack| pack.mask.cover() < 0.2));
        // Halves that look much less like the product are its halves.
        let halves = [likely(2..12, 0.92), likely(2..7, 0.8), likely(7..12, 0.8)];
        assert_eq!(first_of_each(&halves, &[]).len(), 1);
    }

    #[test]
    fn another_product_is_cut_out_of_an_outline() {
        let first = first_of_each(&[pack(2..12)], &[mask(8..12, 5..15)]);
        assert_eq!(first[0].mask, mask(2..8, 5..15));
    }

    #[test]
    fn packs_that_a_look_sees_as_one_thing_stay_two() {
        let two = [pack(2..7), pack(8..13)];
        let mut packs = Packs::of(&two);
        for _ in 0..5 {
            packs.see(&[pack(2..13)], Some(&all(&two)));
            assert_eq!(packs.iter().count(), 2);
        }
        assert!(packs.masks().all(|mask| mask.cover() < 0.15));
    }

    #[test]
    fn a_pack_that_was_taken_away_goes_after_three_looks() {
        let mut packs = Packs::of(&[pack(2..7), pack(12..17)]);
        let left = [pack(2..7)];
        packs.see(&left, Some(&left[0].mask));
        packs.see(&left, Some(&left[0].mask));
        assert_eq!(packs.len(), 2);
        packs.see(&left, Some(&left[0].mask));
        assert_eq!(packs.len(), 1);
    }

    #[test]
    fn one_closer_look_is_enough_when_a_whole_one_missed_the_pack() {
        let mut packs = Packs::of(&[pack(2..7), pack(12..17)]);
        let left = [pack(2..7)];
        packs.see(&left, Some(&left[0].mask));
        packs.deny(part(0.55, 0.4), &[]);
        assert_eq!(packs.len(), 1);
    }

    #[test]
    fn a_pack_that_moves_far_is_still_one_and_keeps_its_light() {
        let mut packs = Packs::of(&[pack(0..5), pack(5..10)]);
        let moved = [pack(5..10), pack(14..19)];
        packs.see(&moved, Some(&all(&moved)));
        assert_eq!(packs.len(), 2);
        let mut ids: Vec<String> = packs.iter().map(|pack| pack.light_id("kent")).collect();
        ids.sort();
        assert_eq!(ids, ["kent", "kent 1"]);
    }

    #[test]
    fn half_an_outline_does_not_make_room_for_a_second_pack() {
        let mut packs = Packs::of(&[pack(4..14)]);
        let here = mask(4..14, 5..15);
        for half in [pack(4..8), pack(10..14), pack(4..8)] {
            packs.see(&[half], Some(&here));
            assert_eq!(packs.len(), 1);
        }
    }

    #[test]
    fn an_outline_is_checked_whole_and_then_at_both_ends() {
        let mut packs = Packs::of(&[pack(2..12)]);
        let here = [pack(2..12)];
        let mut squares = Vec::new();
        for _ in 0..3 * UNCHECKED {
            if let Some(check) = packs.0[0].check() {
                squares.push(check.square);
                packs.check(check.square);
            }
            packs.see(&here, Some(&here[0].mask));
        }
        let [whole, one_end, other_end] = squares[..] else {
            panic!("{squares:?}");
        };
        assert!(whole.side > one_end.side && one_end.overlap(other_end) < 0.5);
    }

    #[test]
    fn a_pack_keeps_its_light_when_another_one_goes() {
        let ids = |packs: &Packs| -> Vec<String> {
            packs.iter().map(|pack| pack.light_id("kent")).collect()
        };
        let mut packs = Packs::of(&[pack(0..5), pack(7..12), pack(14..19)]);
        assert_eq!(ids(&packs), ["kent", "kent 1", "kent 2"]);
        let rest = [pack(0..5), pack(14..19)];
        for _ in 0..MOST_MISSED {
            packs.see(&rest, Some(&all(&rest)));
        }
        assert_eq!(ids(&packs), ["kent", "kent 2"]);
    }

    #[test]
    fn a_moving_phone_makes_no_second_pack() {
        let mut packs = Packs::of(&[pack(0..6)]);
        for start in 1..14 {
            let moved = [pack(start..start + 6)];
            packs.see(&moved, Some(&moved[0].mask));
            assert_eq!(packs.iter().count(), 1);
        }
        packs.see_close(
            &[pack(0..6)],
            &[],
            part(0.0, 0.4),
            Some(&mask(13..19, 5..15)),
        );
        assert_eq!(packs.len(), 1);
    }

    #[test]
    fn a_closer_look_adds_what_the_whole_square_saw_there() {
        let mut packs = Packs::of(&[pack(0..6)]);
        let beside = [pack(8..14)];
        packs.see_close(
            &beside,
            &[],
            part(0.4, 0.4),
            Some(&all(&[pack(0..6), pack(8..14)])),
        );
        assert_eq!(packs.len(), 2);
    }

    #[test]
    fn a_pack_where_two_others_lie_is_dropped() {
        let mut packs = Packs::of(&[pack(2..8), pack(9..15)]);
        packs.0.push(Pack {
            unnamed: 1,
            ..packs.0[0].clone()
        });
        packs.0[2].mask = mask(5..12, 5..15);
        let two = [pack(2..8), pack(9..15)];
        packs.see(&two, Some(&all(&two)));
        assert_eq!(packs.len(), 2);
        assert!(packs.lie_at(&two[0].mask) && packs.lie_at(&two[1].mask));
    }

    const SAME: SameProduct = SameProduct {
        alike: 0.85,
        score: 0.85,
    };

    /// Looks a few times at a pack with a thing beside it that is this much like it.
    fn counted_beside(cosine: f32, score: f32) -> usize {
        let sine = (1.0 - cosine * cosine).sqrt();
        let beside = Outlined {
            embedding: Embedding::new(vec![cosine, sine]).unwrap(),
            ..likely(12..17, score)
        };
        let row = [pack(2..7), beside];
        let mut packs = Packs::of(&row);
        for _ in 0..4 {
            packs.see(&row, Some(&all(&row)));
            packs.count(SAME);
        }
        packs.counted().count()
    }

    #[test]
    fn another_flavour_beside_a_pack_does_not_count() {
        assert_eq!(counted_beside(0.95, 0.8), 2);
        assert_eq!(counted_beside(0.7, 0.8), 1);
    }

    #[test]
    fn a_pack_on_its_other_side_counts_when_it_looks_enough_like_the_product() {
        assert_eq!(counted_beside(0.3, 0.97), 2);
    }

    #[test]
    fn one_look_is_not_enough_to_count_a_second_pack() {
        let mut packs = Packs::of(&[pack(2..7), pack(12..17)]);
        packs.count(SAME);
        assert_eq!(packs.counted().count(), 1);
    }

    #[test]
    fn a_pack_that_closer_looks_deny_is_dropped() {
        let mut packs = Packs::of(&[pack(0..6), pack(12..18)]);
        packs.deny(part(0.55, 0.4), &[]);
        assert_eq!(packs.len(), 2);
        packs.deny(part(0.55, 0.4), &[]);
        assert!(packs.len() == 1 && packs.lie_at(&mask(0..6, 5..15)));
    }
}
