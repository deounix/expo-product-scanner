use std::collections::VecDeque;

use crate::{
    Candidate, Catalogue, Embedding, Mask, Sight,
    light::{Kind, Scene, Thing},
    mask::Square,
    packs::{Outlined, Pack, Packs, SameProduct, first_of_each},
    search::{CloseUp, Search, in_the_middle, parts_of},
};

/// Two outlines more alike than this show the same thing.
const SAME_THING: f32 = 0.5;

/// A thing that takes up less of the square than this may only be too far away: a pack a fifth as
/// high as the square. Closer looks name most of what is larger.
const FAR_AWAY: f32 = 0.03;

/// More closer looks in a row than this say nothing new.
const MOST_MISSED_CLOSE: usize = 2;

/// Closer looks in a row at things beside a product. More would be late to tell that it has gone.
const MOST_IN_A_ROW: usize = 2;

/// Looks at the whole square that see a pack only together with others, before a closer one at it.
const MOST_UNNAMED: usize = 4;

/// Id of the light on something that was not taught, or not surely.
const NO_PRODUCT: &str = "";

/// Tuned per model. A new model needs new numbers.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Policy {
    /// Below this score the thing at a spot is not one we know.
    pub min_score: f32,
    /// The same for the whole square and for a closer look, where fewer other spots can tell
    /// otherwise.
    pub min_score_alone: f32,
    /// How far ahead the best product must be to show it alone.
    pub clear_lead: f32,
    /// A product already in view stays there above this score, as long as nothing fits better.
    pub stay_score: f32,
    /// Looks at the same thing needed before admitting doubt. A sure match does not wait.
    pub steady_looks: usize,
    /// Looks averaged together.
    pub window: usize,
    /// Two looks less alike than this show different things.
    pub same_object: f32,
    /// Two things more alike than this in one look may be packs of the same product.
    pub same_pack: f32,
    /// What a second pack needs to be counted.
    pub same_product: SameProduct,
    /// From this score up a thing that is no product for sure is worth asking about.
    pub min_guess: f32,
    /// A guess on show stays above this score, so that it does not come and go.
    pub stay_guess: f32,
    /// Looks at the same thing before asking about it. The sure match often still comes.
    pub guess_looks: usize,
    /// Most products to offer when it is not clear which one it is.
    pub choices: usize,
    /// With another product in view, looks in a row before one joins it, or before it is gone.
    pub settle_looks: usize,
    /// With a product in view, looks at the whole square after a closer one that found no other.
    pub rest_looks: usize,
    /// Looks at the whole square with a steady stranger in it before saying so. A hand that passes
    /// over a product is there for less.
    pub stranger_looks: usize,
    /// Looks at the whole square with the same doubt beside a product before saying so. The closer
    /// looks in between may settle it first.
    pub doubt_looks: usize,
    /// Looks at the whole square without the product on show before its name goes, whatever lies
    /// there instead.
    pub stale_looks: usize,
}

/// A product that is certain.
#[derive(Clone, Debug, PartialEq)]
pub struct Seen {
    pub product: Candidate,
    /// How many packs of it are in view. Too few when some are hidden or not clear.
    pub count: usize,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Sighting {
    /// Nothing lies there, or only what already lay beside the last product.
    Empty(Option<Hint>),
    /// Something lies there, and it is no product we know.
    Unknown(Option<Hint>),
    /// One thing that could be any of these.
    Unsure(Vec<Candidate>),
    /// One thing that looks a little like these. Covered, blurred or shiny products often do.
    Guess(Vec<Candidate>),
    Sure {
        /// First come first, and from left to right if they came together.
        products: Vec<Seen>,
        /// Other things beside them, each with the products it could be.
        doubtful: Vec<Vec<Candidate>>,
    },
}

/// What the user could change for the camera to see more.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Hint {
    TooDark,
    TooFar,
}

/// What came of one look.
#[derive(Clone, Debug, PartialEq)]
pub struct Look {
    /// Only when it differs from the last one returned.
    pub news: Option<Sighting>,
    /// All that should be lit. `None` when the look was not at the whole square.
    pub scene: Option<Scene>,
    /// The product that a closer look found, if its light should be on.
    pub found: Option<Thing>,
    /// The part of the square to look at next.
    pub next: Square,
}

/// Turns a stream of looks into the few changes worth showing the user.
#[derive(Debug)]
pub struct Scanner {
    pub catalogue: Catalogue,
    policy: Policy,
    whole: Recent,
    spots: Vec<Recent>,
    in_view: Vec<InView>,
    /// The closer look that was asked for.
    asked: Option<CloseUp>,
    search: Search,
    /// Where the last look at the whole square saw anything.
    taken: Option<Mask>,
    /// Other parts to look at closely before the next look at the whole square.
    ahead: Vec<CloseUp>,
    in_a_row: usize,
    rest: usize,
    /// Closer looks since the last whole one that found nothing. They took time as well.
    missed_close: usize,
    /// Whether the last closer look outlined something that has no name. Whole looks may miss it.
    is_stranger_close: bool,
    stale_looks: usize,
    /// What lay beside the products the last time there were any.
    beside: Vec<Mask>,
    empty_looks: usize,
    stranger_looks: usize,
    doubtful: Settling<Vec<Vec<Candidate>>>,
    hint: Settling<Option<Hint>>,
    shown: Option<Sighting>,
}

/// The last looks at one spot, or at the whole square.
#[derive(Debug, Default)]
struct Recent(VecDeque<Embedding>);

#[derive(Debug)]
struct InView {
    product: Candidate,
    /// Empty when only the whole square showed it.
    packs: Packs,
    count: Settling<usize>,
    looks: usize,
    missed: usize,
    /// Whether the look being judged showed it.
    is_fresh: bool,
    /// Where a closer look last saw it, if whole looks cannot tell it. Then only a closer look can
    /// say that it is gone.
    close_up: Option<Square>,
    /// Whether the last closer look at it showed it. Whole ones may then tell it only now and then.
    was_shown_close: bool,
    /// Whether the user may see it yet.
    is_settled: bool,
}

/// Something that changes only after it was seen the same way a few times in a row.
#[derive(Debug)]
struct Settling<T> {
    settled: T,
    next: Option<(T, usize)>,
}

/// A spot, or the whole square, compared with the taught products.
struct Verdict<'a> {
    embedding: &'a Embedding,
    ranked: Vec<Candidate>,
    mask: Option<&'a Mask>,
    looks: usize,
}

struct Found {
    product: Candidate,
    packs: Vec<Outlined>,
    /// See [`InView::close_up`].
    close_up: Option<Square>,
}

impl Scanner {
    #[must_use]
    pub fn new(catalogue: Catalogue, policy: Policy) -> Self {
        Self {
            catalogue,
            policy,
            whole: Recent::default(),
            spots: Vec::new(),
            in_view: Vec::new(),
            asked: None,
            search: Search::default(),
            taken: None,
            ahead: Vec::new(),
            in_a_row: 0,
            rest: 0,
            missed_close: 0,
            is_stranger_close: false,
            stale_looks: 0,
            beside: Vec::new(),
            empty_looks: 0,
            stranger_looks: 0,
            doubtful: Settling::new(Vec::new()),
            hint: Settling::new(None),
            shown: None,
        }
    }

    /// Takes what the model saw in `square`, which should be the one the last look asked for.
    pub fn observe(&mut self, sight: &Sight, square: Square, is_dark: bool) -> Look {
        match self.asked.take() {
            Some(asked) if asked.square == square => self.look_closer(sight, &asked),
            _ if square == Square::WHOLE => self.look_around(sight, is_dark),
            // Asked for before a reset.
            _ => Look {
                news: None,
                scene: None,
                found: None,
                next: Square::WHOLE,
            },
        }
    }

    /// Forgets what is in view, so it is reported again even if it is identical.
    pub fn reset(&mut self) {
        let catalogue = std::mem::replace(&mut self.catalogue, Catalogue::new(0));
        *self = Self::new(catalogue, self.policy);
    }

    fn look_around(&mut self, sight: &Sight, is_dark: bool) -> Look {
        let (whole, spots) = self.compare(sight);
        let masks = spots.iter().filter_map(|spot| spot.mask);
        self.taken = joined(masks.filter(|mask| !mask.runs_off()));
        self.in_a_row = 0;
        let mut found = self.certain(whole.as_ref(), &spots);
        self.keep_what_stayed(whole.as_ref(), &spots, &mut found);
        for found in found {
            self.welcome(found, Square::WHOLE, &[]);
        }
        self.settle();

        let best = spots.iter().chain(&whole).max_by(|a, b| {
            let score = |verdict: &Verdict| verdict.best().map_or(f32::MIN, |c| c.score);
            score(a).total_cmp(&score(b))
        });
        let is_name_stale =
            self.in_view.is_empty() && matches!(self.shown, Some(Sighting::Sure { .. }));
        self.stale_looks = if is_name_stale {
            self.stale_looks + 1
        } else {
            0
        };
        // Whole looks tell soonest that the product has gone.
        self.asked = if (1..self.policy.stale_looks).contains(&self.stale_looks) {
            None
        } else {
            self.closer_look(&spots)
        };
        self.watch_the_rest(&spots);
        self.look_for_hints(&spots, is_dark);
        let sighting = if self.in_view.is_empty() {
            self.without_product(best)
        } else {
            Some(self.products_in_view())
        };
        let news = sighting.and_then(|sighting| self.news(sighting));
        let stranger = best
            .filter(|_| self.in_view.is_empty())
            .and_then(|best| self.stranger(best, &spots));
        self.missed_close = 0;
        Look {
            news,
            scene: Some(self.scene(stranger, &spots)),
            found: None,
            next: self.next(),
        }
    }

    fn next(&self) -> Square {
        self.asked
            .as_ref()
            .map_or(Square::WHOLE, |asked| asked.square)
    }

    /// A part of the square fills the picture now. The rest of it stays as it was.
    fn look_closer(&mut self, sight: &Sight, asked: &CloseUp) -> Look {
        self.is_stranger_close = false;
        self.rest = if self.in_view.is_empty() {
            0
        } else {
            self.policy.rest_looks
        };
        self.in_a_row += 1;
        for known in &mut self.in_view {
            known.packs.check(asked.square);
        }
        let views = close_views(sight, asked);
        let verdicts: Vec<Verdict> = views
            .iter()
            .map(|view| Verdict {
                embedding: view.embedding,
                ranked: self.catalogue.closest(view.embedding, self.policy.choices),
                mask: view.mask.as_ref(),
                looks: 1,
            })
            .collect();
        let is_there = self.find_again(asked, &verdicts);
        let named = self.named_close(&views, &verdicts, asked);
        let has_named = !named.is_empty();
        let shown: Vec<&Mask> = views.iter().filter_map(|view| view.mask.as_ref()).collect();
        for found in named {
            self.welcome(found, asked.square, &shown);
        }
        if has_named {
            self.rest = 1;
            self.asked = self.next_ahead();
        } else if !is_there {
            self.missed_close = (self.missed_close + 1).min(MOST_MISSED_CLOSE);
            let is_alone = self.in_view.iter().all(|known| known.missed > 0);
            self.is_stranger_close = is_alone
                && sight
                    .subject()
                    .is_some_and(|spot| !self.lay_beside(&spot.mask.placed(asked.square)));
            let masks = sight.spots.iter().flatten().map(|spot| &spot.mask);
            // Whole looks tell sooner that something was taken away.
            let is_leaving = self.in_view.iter().any(|known| known.missed > 0);
            self.asked = self
                .next_ahead()
                .or_else(|| asked.deeper(masks))
                .filter(|_| !is_leaving);
        }
        let has_changed = has_named || self.in_view.iter().any(|known| known.missed > 0);
        if has_changed || is_there {
            self.settle();
        }
        let sighting = (!self.in_view.is_empty()).then(|| self.products_in_view());
        let found = self.lit_there(&verdicts, asked);
        Look {
            news: sighting.and_then(|sighting| self.news(sighting)),
            scene: None,
            found,
            next: self.next(),
        }
    }

    /// The next of the parts that the last look at the whole square left open, unless a closer look
    /// has told meanwhile what lies there.
    fn next_ahead(&mut self) -> Option<CloseUp> {
        let ahead = std::mem::take(&mut self.ahead);
        if self.in_a_row >= MOST_IN_A_ROW {
            return None;
        }
        let known = joined(self.in_view.iter().flat_map(|known| known.packs.masks()));
        let is_open = |part: &CloseUp| match (&part.outline, &known) {
            (Some(outline), Some(known)) => !outline.lies_on(known),
            _ => true,
        };
        let mut open = ahead.into_iter().filter(is_open);
        let next = open.next();
        self.ahead = open.collect();
        if let Some(next) = &next {
            self.search.remember(next.square);
        }
        next
    }

    /// Every product that a closer look is certain of. The best one first, and of the others only
    /// those that it shows in full.
    fn named_close(&self, views: &[View], verdicts: &[Verdict], asked: &CloseUp) -> Vec<Found> {
        let Policy {
            min_score_alone,
            clear_lead,
            stay_score,
            ..
        } = self.policy;
        let mut certain: Vec<(&Candidate, &Verdict, bool)> = verdicts
            .iter()
            .zip(views)
            .filter_map(|(verdict, view)| {
                let product = verdict.certain(min_score_alone, clear_lead)?;
                Some((product, verdict, view.is_complete))
            })
            .collect();
        certain.sort_by(|(a, ..), (b, ..)| b.score.total_cmp(&a.score));
        let Some((best, verdict, _)) = certain.first() else {
            return Vec::new();
        };
        let complete = certain
            .iter()
            .filter(|(.., is_complete)| *is_complete)
            .filter_map(|(product, verdict, _)| Some((*product, verdict.outlined()?)));
        let mut found = grouped(complete);
        let complete = verdicts.iter().zip(views).filter(|(_, v)| v.is_complete);
        self.add_twins(&mut found, complete.map(|(verdict, _)| verdict));
        for found in &mut found {
            let known = self.in_view.iter().find(|known| found.is(&known.product));
            let close_up = known.filter(|known| known.missed == 0);
            found.close_up = close_up.map_or(Some(asked.square), |known| known.close_up);
        }
        if !found.iter().any(|found| found.is(best)) {
            // Without an outline of its own, this look may show the product where it was all along.
            let is_vague = verdict.mask == asked.outline.as_ref();
            let is_known = self.in_view.iter().any(|known| {
                known.is(best) && known.missed == 0 && (is_vague || !known.packs.is_empty())
            });
            // An outline that goes on elsewhere shows where the product is, but not how many.
            let shows_it = |verdict: &&Verdict| verdict.still_shows(best, stay_score);
            let outlined = outlined_first(verdicts.iter().filter(shows_it));
            let mask = verdict.mask.or_else(|| outlined?.mask);
            let packs = mask.filter(|_| !is_known).map(|mask| Outlined {
                mask: mask.clone(),
                score: 0.0,
                embedding: verdict.embedding.clone(),
            });
            let known = self.in_view.iter().find(|known| known.is(best));
            let known = known.filter(|known| known.missed == 0);
            found.insert(
                0,
                Found {
                    product: (*best).clone(),
                    packs: packs.into_iter().collect(),
                    close_up: known.map_or(Some(asked.square), |known| known.close_up),
                },
            );
        }
        found
    }

    /// Whether the product that this look was asked for is still there.
    fn find_again(&mut self, asked: &CloseUp, verdicts: &[Verdict]) -> bool {
        let mut known = self.in_view.iter_mut();
        let known =
            known.find(|known| asked.product_id.as_ref() == Some(&known.product.product_id));
        let Some(known) = known else {
            return false;
        };
        let shows_it =
            |verdict: &&Verdict| verdict.still_shows(&known.product, self.policy.stay_score);
        let Some(again) = outlined_first(verdicts.iter().filter(shows_it)) else {
            if known.close_up.is_none() && known.missed == 0 {
                known.packs.deny(asked.square, &[]);
                return false;
            }
            known.was_shown_close = false;
            known.miss();
            return false;
        };
        let place = again.mask.filter(|_| known.packs.len() < 2);
        if let Some(mask) = place {
            known.packs = Packs::of(&[Outlined {
                mask: mask.clone(),
                score: again.best().map_or(0.0, |best| best.score),
                embedding: again.embedding.clone(),
            }]);
        } else {
            let shown = verdicts
                .iter()
                .filter(shows_it)
                .filter_map(Verdict::outlined);
            let shown: Vec<Outlined> = shown.collect();
            known.packs.confirm(&shown);
            let shown: Vec<&Mask> = shown.iter().map(|one| &one.mask).collect();
            known.packs.deny(asked.square, &shown);
        }
        if known.close_up.is_some() || known.missed > 0 {
            known.close_up = Some(asked.square);
        }
        known.was_shown_close = true;
        known.see();
        true
    }

    fn lit_there(&self, verdicts: &[Verdict], asked: &CloseUp) -> Option<Thing> {
        let seen = self.in_view.iter().filter(|known| known.missed == 0);
        let mut lit = seen.flat_map(InView::lit);
        let is_there = |mask: &Mask| verdicts.iter().any(|v| v.mask == Some(mask));
        let (id, mask) = lit.find(|(_, mask)| is_there(mask))?;
        Some(Thing {
            id,
            kind: Kind::Product,
            mask: mask.clone(),
            is_outlined: asked.outline.as_ref() != Some(mask),
        })
    }

    fn compare<'a>(&mut self, sight: &'a Sight) -> (Option<Verdict<'a>>, Vec<Verdict<'a>>) {
        let (catalogue, policy) = (&self.catalogue, &self.policy);
        let judge = |recent: &mut Recent, embedding: &'a Embedding, mask: Option<&'a Mask>| {
            let average = recent.add(embedding, policy)?;
            Some(Verdict {
                embedding,
                ranked: catalogue.closest(&average, policy.choices),
                mask,
                looks: recent.0.len(),
            })
        };
        let whole = judge(&mut self.whole, &sight.whole, None);
        self.spots.resize_with(sight.spots.len(), Recent::default);
        let mut spots = Vec::new();
        for (recent, spot) in self.spots.iter_mut().zip(&sight.spots) {
            match spot {
                Some(spot) => spots.extend(judge(recent, &spot.embedding, Some(&spot.mask))),
                None => recent.0.clear(),
            }
        }
        (whole, spots)
    }

    /// Every product seen beyond doubt, and only one for each thing. The whole square has a say when
    /// no spot is certain.
    fn certain(&self, whole: Option<&Verdict>, spots: &[Verdict]) -> Vec<Found> {
        let Policy {
            min_score,
            min_score_alone,
            clear_lead,
            ..
        } = self.policy;
        let mut certain: Vec<(&Candidate, Outlined)> = spots
            .iter()
            .filter_map(|spot| Some((spot.certain(min_score, clear_lead)?, spot.outlined()?)))
            .collect();
        certain.sort_by(|(a, _), (b, _)| b.score.total_cmp(&a.score));
        let mut found = grouped(certain.into_iter());
        if found.is_empty() {
            let alone = whole.and_then(|w| w.certain(min_score_alone, clear_lead));
            return alone
                .map(|product| Found {
                    product: product.clone(),
                    packs: Vec::new(),
                    close_up: None,
                })
                .into_iter()
                .collect();
        }
        self.add_twins(&mut found, spots.iter());
        let from_left = |found: &Found| found.packs.first().map_or(0.0, |p| p.mask.from_left());
        found.sort_by(|a, b| from_left(a).total_cmp(&from_left(b)));
        found
    }

    /// Next to a pack that is certain, another one needs less: it looks the same in the same light.
    fn add_twins<'a>(&self, found: &mut [Found], verdicts: impl Iterator<Item = &'a Verdict<'a>>) {
        let verdicts: Vec<&Verdict> = verdicts.collect();
        for at in 0..found.len() {
            let Some(one) = found.get(at) else { continue };
            let is_known = |mask: &Mask| one.packs.iter().any(|pack| pack.mask == *mask);
            let twins = self.twins(&one.product, is_known, &verdicts);
            let is_free = |twin: &Outlined| !found.iter().any(|f| f.lies_at(&twin.mask));
            let twins: Vec<Outlined> = twins.into_iter().filter(is_free).collect();
            if let Some(one) = found.get_mut(at) {
                one.packs.extend(twins);
                one.packs = first_of_each(&one.packs, &[]);
            }
        }
    }

    /// The outlines that look like this product, and just like one that is known to show it.
    fn twins(
        &self,
        product: &Candidate,
        is_known: impl Fn(&Mask) -> bool,
        verdicts: &[&Verdict],
    ) -> Vec<Outlined> {
        let shows_it = |verdict: &&&Verdict| verdict.still_shows(product, self.policy.stay_score);
        let showing = || verdicts.iter().filter(shows_it);
        let known: Vec<&Embedding> = showing()
            .filter(|verdict| verdict.mask.is_some_and(&is_known))
            .map(|verdict| verdict.embedding)
            .collect();
        let is_twin = |verdict: &&&Verdict| {
            let mut known = known.iter();
            known.any(|known| known.cosine(verdict.embedding) >= self.policy.same_pack)
        };
        let twins = showing().filter(is_twin);
        twins.filter_map(|verdict| verdict.outlined()).collect()
    }

    /// Counts a product as seen while the thing at its place still looks most like it.
    fn keep_what_stayed(
        &mut self,
        whole: Option<&Verdict>,
        spots: &[Verdict],
        found: &mut [Found],
    ) {
        let all: Vec<&Verdict> = spots.iter().collect();
        let twins = self.in_view.iter().map(|known| {
            let is_known = |mask: &Mask| known.packs.lie_at(mask);
            self.twins(&known.product, is_known, &all)
        });
        let twins: Vec<Vec<Outlined>> = twins.collect();
        for (known, twins) in self.in_view.iter_mut().zip(twins) {
            let is_best =
                |verdict: &&Verdict| verdict.still_shows(&known.product, self.policy.stay_score);
            let named = spots.iter().filter(is_best).filter_map(Verdict::outlined);
            let is_free = |one: &Outlined| !found.iter().any(|f| f.lies_at(&one.mask));
            let named = named.filter(|one| known.packs.lie_on(&one.mask));
            let mut stayed: Vec<Outlined> = named.chain(twins).filter(is_free).collect();
            stayed.sort_by(|a, b| b.score.total_cmp(&a.score));
            stayed = first_of_each(&stayed, &[]);
            if let Some(again) = found.iter_mut().find(|f| f.is(&known.product)) {
                again.packs.append(&mut stayed);
            } else if !stayed.is_empty()
                || known.packs.is_empty() && whole.as_ref().is_some_and(is_best)
            {
                known.close_up = None;
                known.packs.see(&stayed, self.taken.as_ref());
                known.see();
            } else if known.close_up.is_none() || found.iter().any(|f| f.replaces(known)) {
                known.miss();
            } else {
                known.follow(spots, self.taken.as_ref());
            }
        }
    }

    fn welcome(&mut self, found: Found, square: Square, shown: &[&Mask]) {
        if let Some(known) = self.in_view.iter_mut().find(|k| found.is(&k.product)) {
            known.product = found.product;
            known.close_up = found.close_up;
            known.was_shown_close = square != Square::WHOLE;
            if square == Square::WHOLE {
                known.packs.see(&found.packs, self.taken.as_ref());
            } else {
                known
                    .packs
                    .see_close(&found.packs, shown, square, self.taken.as_ref());
            }
            known.see();
            return;
        }
        // Whatever lay here before has been swapped for this one.
        self.in_view
            .retain(|known| known.missed == 0 || !found.replaces(known));
        self.in_view.push(InView {
            packs: Packs::of(&found.packs),
            product: found.product,
            count: Settling::new(1),
            looks: 1,
            missed: 0,
            is_fresh: true,
            close_up: found.close_up,
            was_shown_close: found.close_up.is_some(),
            is_settled: false,
        });
    }

    fn settle(&mut self) {
        let patience = self.policy.settle_looks;
        self.in_view
            .retain(|known| known.missed < if known.is_settled { patience } else { 1 });
        let has_company = self.in_view.iter().any(|known| known.is_settled);
        for known in &mut self.in_view {
            known.is_settled |= !has_company || known.looks >= patience;
            if std::mem::take(&mut known.is_fresh) {
                known.packs.count(self.policy.same_product);
                let count = known.packs.counted().count().max(1);
                // More than one look has told already that there are more.
                let patience = if count > known.count.settled {
                    1
                } else {
                    patience
                };
                known.count.see(count, patience, |a, b| a == b);
            }
        }
    }

    fn watch_the_rest(&mut self, spots: &[Verdict]) {
        if self.in_view.iter().all(|known| known.missed > 0) {
            self.look_for_strangers(spots);
            return;
        }
        self.empty_looks = 0;
        self.stranger_looks = 0;
        // Something new may lie where a missed one was.
        if self.in_view.iter().all(|known| known.missed == 0) {
            self.look_beside(spots);
        }
    }

    /// Counts how long nothing has been there, or something new, since the last product left.
    fn look_for_strangers(&mut self, spots: &[Verdict]) {
        let is_new = |mask: &Mask| !mask.runs_off() && !self.lay_beside(mask);
        let newcomers: Vec<&Verdict> = spots
            .iter()
            .filter(|spot| spot.mask.is_some_and(is_new))
            .collect();
        let is_steady = newcomers.iter().any(|spot| self.is_steady(spot));
        if newcomers.is_empty() && !self.is_stranger_close {
            self.empty_looks += 1 + self.missed_close;
            self.stranger_looks = 0;
            return;
        }
        self.empty_looks = 0;
        if is_steady {
            self.stranger_looks += 1 + self.missed_close;
        } else if newcomers.is_empty() {
            self.stranger_looks += self.missed_close;
        } else {
            self.stranger_looks = 0;
        }
    }

    fn lay_beside(&self, mask: &Mask) -> bool {
        self.beside.iter().any(|b| b.overlap(mask) > SAME_THING)
    }

    /// Closer looks count only between two whole ones that both saw the thing.
    fn is_steady(&self, verdict: &Verdict) -> bool {
        let between = verdict.looks.saturating_sub(1) * self.missed_close;
        verdict.looks + between > self.policy.steady_looks
    }

    fn look_for_hints(&mut self, spots: &[Verdict], is_dark: bool) {
        let masks = || spots.iter().filter_map(|spot| spot.mask);
        let is_far = masks().next().is_some() && masks().all(|mask| mask.cover() < FAR_AWAY);
        let hint = match (is_dark, is_far) {
            (true, _) => Some(Hint::TooDark),
            (false, true) => Some(Hint::TooFar),
            (false, false) => None,
        };
        self.hint.see(hint, self.policy.steady_looks, |a, b| a == b);
    }

    /// Remembers what lies beside the products, and what it could be.
    fn look_beside(&mut self, spots: &[Verdict]) {
        let places = || self.in_view.iter().flat_map(|known| known.packs.masks());
        // A product that only the whole square shows could be at any of the spots.
        let is_placed = self.in_view.iter().all(|known| !known.packs.is_empty());
        let mut others: Vec<(&Verdict, &Mask)> = spots
            .iter()
            .filter(|_| is_placed)
            .filter_map(|spot| Some((spot, spot.mask?)))
            .filter(|(_, mask)| !places().any(|place| place.lies_on(mask)))
            .collect();
        self.beside = others.iter().map(|(_, mask)| (*mask).clone()).collect();

        let score = |spot: &Verdict| spot.best().map_or(f32::MIN, |best| best.score);
        others.sort_by(|(a, _), (b, _)| score(b).total_cmp(&score(a)));
        let mut things: Vec<&Mask> = Vec::new();
        let mut doubtful = Vec::new();
        for (spot, mask) in others {
            let close = spot.lookalikes(self.policy.min_score, &self.policy);
            let is_steady = spot.looks > self.policy.steady_looks && !mask.runs_off();
            if is_steady && !close.is_empty() && !things.iter().any(|thing| thing.lies_on(mask)) {
                things.push(mask);
                doubtful.push(close);
            }
        }
        self.doubtful
            .see(doubtful, self.policy.doubt_looks, |a, b| same_doubts(a, b));
    }

    fn products_in_view(&self) -> Sighting {
        let settled = self.in_view.iter().filter(|known| known.is_settled);
        Sighting::Sure {
            products: settled
                .map(|known| Seen {
                    product: known.product.clone(),
                    count: known.count.settled,
                })
                .collect(),
            doubtful: self.doubtful.settled.clone(),
        }
    }

    /// What to say when no product is certain. Nothing yet, until the view has been steady.
    fn without_product(&mut self, best: Option<&Verdict>) -> Option<Sighting> {
        self.doubtful = Settling::new(Vec::new());
        let policy = &self.policy;
        let close_to = |least| best.map_or(Vec::new(), |best| best.lookalikes(least, policy));
        let has_stayed = |looks| best.is_some_and(|best| best.looks >= looks);
        let close = close_to(policy.min_score);
        if !close.is_empty() {
            self.stranger_looks = 0;
            return has_stayed(policy.steady_looks).then_some(Sighting::Unsure(close));
        }
        let is_guessing = matches!(self.shown, Some(Sighting::Guess(_)));
        let guess = close_to(if is_guessing {
            policy.stay_guess
        } else {
            policy.min_guess
        });
        if !guess.is_empty() && has_stayed(policy.guess_looks) {
            return Some(Sighting::Guess(guess));
        }
        // It would only be taken back a moment later.
        if !guess.is_empty() && self.stale_looks < policy.stale_looks {
            return None;
        }
        if self.empty_looks >= policy.steady_looks {
            let hint = self.hint.settled.filter(|hint| *hint == Hint::TooDark);
            return Some(Sighting::Empty(hint));
        }
        let is_stranger =
            self.stranger_looks >= policy.stranger_looks || self.stale_looks >= policy.stale_looks;
        is_stranger.then_some(Sighting::Unknown(self.hint.settled))
    }

    /// The thing to outline when no product is certain, once the view is steady. Never the counter.
    /// Agrees with what the user reads about it.
    fn stranger<'a>(&self, best: &Verdict<'a>, spots: &[Verdict<'a>]) -> Option<(Kind, &'a Mask)> {
        let is_steady = |verdict: &&Verdict| self.is_steady(verdict);
        let is_like_some = !best
            .lookalikes(self.policy.min_guess, &self.policy)
            .is_empty();
        let kind = match self.shown {
            Some(Sighting::Unsure(_) | Sighting::Guess(_)) => Kind::Doubtful,
            Some(Sighting::Unknown(_)) => Kind::Stranger,
            _ if is_like_some => Kind::Doubtful,
            _ => Kind::Stranger,
        };
        let mask = if is_like_some && best.mask.is_some() {
            Some(best).filter(is_steady)?.mask
        } else {
            let steady = spots.iter().filter(is_steady).filter_map(|spot| spot.mask);
            steady
                .filter(|mask| !mask.runs_off())
                .max_by(|a, b| a.cover().total_cmp(&b.cover()))
        };
        mask.filter(|mask| !mask.runs_off())
            .map(|mask| (kind, mask))
    }

    /// A small thing is easier to tell when it fills the picture. Goes through the ones without a
    /// name, and keeps an eye on a product that can only be told from close up.
    fn closer_look(&mut self, spots: &[Verdict]) -> Option<CloseUp> {
        let is_doubted = |known: &InView| {
            known.close_up.is_none() && known.missed > 0 || known.packs.iter().any(Pack::is_missed)
        };
        self.ahead.clear();
        let has_new =
            |known: &InView| known.packs.len() > 1 && known.packs.iter().any(Pack::is_new);
        if self.in_view.iter().any(has_new) && !self.in_view.iter().any(is_doubted) {
            return None;
        }
        let open = self.open_parts();
        if !self.in_view.iter().any(is_doubted) {
            let is_new = |part: &&CloseUp| !self.search.remembers(part.square);
            let mut new = open.iter().filter(is_new).cloned();
            if let Some(next) = new.next() {
                self.ahead = new.collect();
                self.search.remember(next.square);
                return Some(next);
            }
        }
        if self.rest > 0 && !self.in_view.iter().any(is_doubted) {
            self.rest -= 1;
            return None;
        }
        let is_named = |mask: &Mask| self.in_view.iter().any(|known| known.may_lie_at(mask));
        let mut unnamed: Vec<(f32, CloseUp)> = spots
            .iter()
            .filter_map(|spot| Some((spot.best()?.score, spot.mask?)))
            .filter(|(_, mask)| !is_named(mask))
            .filter_map(|(score, mask)| Some((score, CloseUp::of(mask)?)))
            .collect();
        if self.in_view.is_empty() {
            unnamed.extend(in_the_middle());
        }
        unnamed.extend(open.into_iter().map(|part| (0.0, part)));
        let known: Vec<(f32, CloseUp)> = self
            .in_view
            .iter()
            .filter_map(|known| Some((known.product.score, known.closer_look()?)))
            .collect();
        let is_missed = self.in_view.iter().any(is_doubted);
        let is_others_turn = known
            .iter()
            .any(|(_, known)| self.search.was_just_at(known.square));
        let is_about_known =
            unnamed.is_empty() || !known.is_empty() && (is_missed || !is_others_turn);
        self.search
            .choose(if is_about_known { known } else { unnamed })
    }

    /// Where something lies beside the packs that are known, and packs that may be two. All of it
    /// together comes first, because one look at it may tell everything.
    fn open_parts(&self) -> Vec<CloseUp> {
        let Some(taken) = &self.taken else {
            return Vec::new();
        };
        let known: Vec<&Pack> = self
            .in_view
            .iter()
            .flat_map(|known| known.packs.iter())
            .collect();
        let masks: Vec<&Mask> = known.iter().map(|pack| &pack.mask).collect();
        let rest =
            joined(masks.iter().copied()).map_or_else(|| taken.clone(), |all| taken.without(&all));
        let beside = parts_of(&rest, &masks);
        let mut parts: Vec<CloseUp> = known.iter().filter_map(|pack| pack.check()).collect();
        if beside.len() + known.len() > 1 && !(beside.is_empty() && parts.is_empty()) {
            parts.splice(0..0, CloseUp::of(taken).into_iter().chain(beside));
        }
        parts
    }

    fn news(&mut self, sighting: Sighting) -> Option<Sighting> {
        if self.shown.as_ref().is_some_and(|s| s.same_as(&sighting)) {
            return None;
        }
        self.shown = Some(sighting.clone());
        Some(sighting)
    }

    fn scene(&self, stranger: Option<(Kind, &Mask)>, spots: &[Verdict]) -> Scene {
        // The next look tells whether this one is still there. Until then its light stays.
        let asked = self.asked.as_ref().and_then(|a| a.product_id.as_ref());
        let is_asked = |known: &&InView| asked == Some(&known.product.product_id);
        let known = self.in_view.iter();
        let lit = known
            .filter(|known| known.missed == 0 || known.was_shown_close && is_asked(known))
            .flat_map(InView::lit);
        let products = lit.map(|(id, mask)| Thing {
            id,
            kind: Kind::Product,
            mask: mask.clone(),
            is_outlined: spots.iter().any(|spot| spot.mask == Some(mask)),
        });
        let stranger = stranger.map(|(kind, mask)| Thing {
            id: NO_PRODUCT.to_owned(),
            kind,
            mask: mask.clone(),
            is_outlined: true,
        });
        let things: Vec<Thing> = products.chain(stranger).collect();
        let is_open = |known: &&InView| known.close_up.is_some() || is_asked(known);
        let open: Vec<&InView> = self.in_view.iter().filter(is_open).collect();
        let others = spots.iter().filter_map(|spot| spot.mask).filter(|mask| {
            !mask.runs_off()
                && !things.iter().any(|thing| mask.lies_on(&thing.mask))
                && !open.iter().any(|known| known.may_lie_at(mask))
        });
        Scene {
            others: others.cloned().collect(),
            things,
        }
    }
}

impl Recent {
    /// Returns the average of the last looks, this one included. Starts over at another thing.
    fn add(&mut self, embedding: &Embedding, policy: &Policy) -> Option<Embedding> {
        let last = self.0.back();
        if last.is_some_and(|last| last.cosine(embedding) < policy.same_object) {
            self.0.clear();
        }
        self.0.push_back(embedding.clone());
        if self.0.len() > policy.window {
            self.0.pop_front();
        }
        Embedding::mean(&self.0).ok()
    }
}

impl Verdict<'_> {
    fn best(&self) -> Option<&Candidate> {
        self.ranked.first()
    }

    fn outlined(&self) -> Option<Outlined> {
        Some(Outlined {
            mask: self.mask?.clone(),
            score: self.best()?.score,
            embedding: self.embedding.clone(),
        })
    }

    fn certain(&self, min_score: f32, clear_lead: f32) -> Option<&Candidate> {
        let best = self.best()?;
        let second = self.ranked.get(1).map_or(f32::MIN, |c| c.score);
        (best.score >= min_score && best.score - second >= clear_lead).then_some(best)
    }

    /// A product already in view needs less.
    fn still_shows(&self, product: &Candidate, stay_score: f32) -> bool {
        self.best()
            .is_some_and(|best| best.product_id == product.product_id && best.score >= stay_score)
    }

    /// The products it could be. Empty when none scores `least`.
    fn lookalikes(&self, least: f32, policy: &Policy) -> Vec<Candidate> {
        let Some(best) = self.best().filter(|best| best.score >= least) else {
            return Vec::new();
        };
        let close = |c: &&Candidate| best.score - c.score < policy.clear_lead;
        self.ranked.iter().take_while(close).cloned().collect()
    }
}

impl Found {
    fn is(&self, product: &Candidate) -> bool {
        self.product.product_id == product.product_id
    }

    /// Without a place it could be anywhere.
    fn lies_at(&self, mask: &Mask) -> bool {
        let mut masks = self.packs.iter().map(|pack| &pack.mask);
        self.packs.is_empty() || masks.any(|known| known.overlap(mask) > SAME_THING)
    }

    /// Whether it is another product that lies where this one was.
    fn replaces(&self, known: &InView) -> bool {
        let is_here = match known.close_up {
            Some(square) if known.packs.is_empty() => self.lies_in(square),
            _ => known.packs.is_empty() || known.packs.masks().any(|p| self.lies_at(p)),
        };
        !self.is(&known.product) && is_here
    }

    fn lies_in(&self, square: Square) -> bool {
        if self.packs.is_empty() {
            return self
                .close_up
                .is_none_or(|own| own.overlap(square) > f32::EPSILON);
        }
        self.packs.iter().any(|pack| pack.mask.is_in(square))
    }
}

impl InView {
    fn is(&self, product: &Candidate) -> bool {
        self.product.product_id == product.product_id
    }

    /// One that only the whole square shows could be at any of the spots.
    fn may_lie_at(&self, mask: &Mask) -> bool {
        let is_anywhere = self.packs.is_empty() && self.close_up.is_none();
        is_anywhere || self.packs.lie_at(mask)
    }

    fn see(&mut self) {
        self.looks += 1;
        self.missed = 0;
        self.is_fresh = true;
    }

    /// Moves its packs along with the outlines that the whole square still shows there.
    fn follow(&mut self, spots: &[Verdict], taken: Option<&Mask>) {
        let masks = spots.iter().filter_map(|spot| spot.mask);
        self.packs.follow(masks);
        if self.missed == 0 && self.packs.are_on(taken) {
            self.packs.see(&[], taken);
            self.see();
        }
    }

    /// The look that tells whether it is still there. `None` when a whole look does.
    fn closer_look(&self) -> Option<CloseUp> {
        let hard = self.hard_packs().max_by_key(|p| (p.is_missed(), p.unnamed));
        if self.close_up.is_none() && self.missed == 0 && hard.is_none() {
            return None;
        }
        let place = hard.or_else(|| self.packs.iter().next());
        let place = place.and_then(|pack| CloseUp::of(&pack.mask));
        Some(CloseUp {
            square: place.map(|place| place.square).or(self.close_up)?,
            outline: None,
            product_id: Some(self.product.product_id.clone()),
            is_second: false,
        })
    }

    /// Those that whole looks lose, or see only together with others.
    fn hard_packs(&self) -> impl Iterator<Item = &Pack> {
        let packs = self.packs.iter();
        packs.filter(|pack| pack.is_missed() || pack.unnamed >= MOST_UNNAMED)
    }

    fn miss(&mut self) {
        self.looks = 0;
        self.missed += 1;
    }

    /// The packs that the user may see.
    fn lit(&self) -> impl Iterator<Item = (String, &Mask)> {
        let count = if self.is_settled {
            self.count.settled
        } else {
            0
        };
        let packs = self.packs.counted().take(count);
        packs.map(|pack| (pack.light_id(&self.product.product_id), &pack.mask))
    }
}

impl<T> Settling<T> {
    fn new(settled: T) -> Self {
        Self {
            settled,
            next: None,
        }
    }

    fn see(&mut self, seen: T, patience: usize, is_same: impl Fn(&T, &T) -> bool) {
        if is_same(&self.settled, &seen) {
            self.settled = seen;
            self.next = None;
            return;
        }
        let looks = match self.next.take() {
            Some((next, looks)) if is_same(&next, &seen) => looks + 1,
            _ => 1,
        };
        if looks >= patience {
            self.settled = seen;
        } else {
            self.next = Some((seen, looks));
        }
    }
}

impl Sighting {
    /// Same products, ignoring small score changes and order.
    fn same_as(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::Empty(a), Self::Empty(b)) | (Self::Unknown(a), Self::Unknown(b)) => a == b,
            (Self::Unsure(a), Self::Unsure(b)) | (Self::Guess(a), Self::Guess(b)) => {
                same_choices(a, b)
            }
            (
                Self::Sure { products, doubtful },
                Self::Sure {
                    products: others,
                    doubtful: other_doubts,
                },
            ) => {
                let is_same = |a: &Seen, b: &Seen| {
                    a.product.product_id == b.product.product_id && a.count == b.count
                };
                same_set(products, others, is_same) && same_doubts(doubtful, other_doubts)
            }
            _ => false,
        }
    }
}

/// Something that a closer look shows, and where it lies in the whole square.
struct View<'a> {
    embedding: &'a Embedding,
    mask: Option<Mask>,
    /// Whether this look outlined it, and all of it.
    is_complete: bool,
}

fn close_views<'a>(sight: &'a Sight, asked: &CloseUp) -> Vec<View<'a>> {
    let shown = |embedding: &'a Embedding, mask: &Mask| View {
        embedding,
        mask: Some(mask.placed(asked.square)),
        is_complete: !mask.is_cut_off(asked.square),
    };
    let subject = sight.subject();
    let mut views = subject.map_or_else(
        || {
            vec![View {
                embedding: &sight.whole,
                mask: asked.outline.clone(),
                is_complete: false,
            }]
        },
        |spot| {
            vec![
                shown(&spot.embedding, &spot.mask),
                View {
                    is_complete: false,
                    ..shown(&sight.whole, &spot.mask)
                },
            ]
        },
    );
    let spots = sight.spots.iter().flatten();
    let spots = spots.filter(|spot| !spot.mask.runs_off());
    views.extend(spots.map(|spot| shown(&spot.embedding, &spot.mask)));
    views
}

/// Takes the certain outlines, best first, and puts together those of the same product.
fn grouped<'a>(certain: impl Iterator<Item = (&'a Candidate, Outlined)>) -> Vec<Found> {
    let mut found: Vec<Found> = Vec::new();
    for (product, outlined) in certain {
        if found.iter().any(|known| known.lies_at(&outlined.mask)) {
            continue;
        }
        match found.iter_mut().find(|known| known.is(product)) {
            Some(known) => known.packs.push(outlined),
            None => found.push(Found {
                product: product.clone(),
                packs: vec![outlined],
                close_up: None,
            }),
        }
    }
    for at in 0..found.len() {
        let others = found.iter().enumerate().filter(|(other, _)| *other != at);
        let others: Vec<Mask> = others
            .flat_map(|(_, other)| other.packs.iter().map(|pack| pack.mask.clone()))
            .collect();
        if let Some(found) = found.get_mut(at) {
            found.packs = first_of_each(&found.packs, &others);
        }
    }
    found
}

fn joined<'a>(mut masks: impl Iterator<Item = &'a Mask>) -> Option<Mask> {
    let first = masks.next()?.clone();
    Some(masks.fold(first, |all, mask| all.joined(mask)))
}

fn outlined_first<'a, 'b>(
    mut verdicts: impl Iterator<Item = &'a Verdict<'b>>,
) -> Option<&'a Verdict<'b>> {
    let first = verdicts.next()?;
    let outlined = std::iter::once(first)
        .chain(verdicts)
        .find(|verdict| verdict.mask.is_some());
    outlined.or(Some(first))
}

fn same_choices(a: &[Candidate], b: &[Candidate]) -> bool {
    same_set(a, b, |x, y| x.product_id == y.product_id)
}

fn same_doubts(a: &[Vec<Candidate>], b: &[Vec<Candidate>]) -> bool {
    same_set(a, b, |x, y| same_choices(x, y))
}

fn same_set<T>(a: &[T], b: &[T], is_same: impl Fn(&T, &T) -> bool) -> bool {
    a.len() == b.len() && a.iter().all(|x| b.iter().any(|y| is_same(x, y)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Spot, mask::share_of};

    const POLICY: Policy = Policy {
        min_score: 0.7,
        min_score_alone: 0.75,
        clear_lead: 0.1,
        stay_score: 0.55,
        steady_looks: 2,
        window: 3,
        same_pack: 0.8,
        same_product: SameProduct {
            alike: 0.85,
            score: 0.9,
        },
        same_object: 0.8,
        min_guess: 0.65,
        stay_guess: 0.55,
        guess_looks: 3,
        choices: 3,
        settle_looks: 2,
        rest_looks: 1,
        stranger_looks: 2,
        doubt_looks: 2,
        stale_looks: 5,
    };

    const COLA: [f32; 4] = [1.0, 0.0, 0.0, 0.0];
    const COLA_ZERO: [f32; 4] = [0.98, 0.2, 0.0, 0.0];
    const RICE: [f32; 4] = [0.0, 0.0, 1.0, 0.0];
    const TEA: [f32; 4] = [0.0, 0.0, 0.0, 1.0];
    /// Between the two colas.
    const A_COLA: [f32; 4] = [1.0, 0.1, 0.0, 0.0];
    const LIGHTER: [f32; 4] = [0.0, 1.0, 0.0, 0.0];
    const NOTHING_LIKE: [f32; 4] = [-1.0, 0.0, 0.0, 0.0];
    const TEA_STAIN: [f32; 4] = [0.0, 0.7, 0.0, 0.3];
    /// Most like rice, but not enough.
    const FAR_RICE: [f32; 4] = [0.0, 0.8, 0.6, 0.0];

    const SIDE: usize = 10;
    const LEFT: std::ops::Range<usize> = 0..4;
    const RIGHT: std::ops::Range<usize> = 5..9;

    fn embedding(values: [f32; 4]) -> Embedding {
        Embedding::new(values.to_vec()).unwrap()
    }

    fn scanner() -> Scanner {
        let mut catalogue = Catalogue::new(4);
        for (id, values) in [
            ("cola", COLA),
            ("cola-zero", COLA_ZERO),
            ("rice", RICE),
            ("tea", TEA),
        ] {
            catalogue.put(id.into(), &[embedding(values)], &[]).unwrap();
        }
        Scanner::new(catalogue, POLICY)
    }

    /// A thing half as high as the square.
    fn thing(values: [f32; 4], columns: std::ops::Range<usize>) -> Spot {
        let is_on = |at: usize| columns.contains(&(at % SIDE)) && at / SIDE < SIDE / 2;
        let pixels = (0..SIDE * SIDE).map(|at| if is_on(at) { 1.0 } else { 0.0 });
        Spot {
            embedding: embedding(values),
            mask: Mask::new(pixels.collect()).unwrap(),
        }
    }

    fn sight(whole: [f32; 4], spots: impl IntoIterator<Item = Spot>) -> Sight {
        Sight {
            whole: embedding(whole),
            spots: spots.into_iter().map(Some).collect(),
        }
    }

    /// The square shows one thing and nothing around it to outline.
    fn plain(whole: [f32; 4]) -> Sight {
        sight(whole, [])
    }

    fn around(scanner: &mut Scanner, sight: &Sight) -> Look {
        scanner.observe(sight, Square::WHOLE, false)
    }

    fn sure(news: Option<Sighting>) -> Vec<String> {
        match news {
            Some(Sighting::Sure { products, .. }) => products
                .into_iter()
                .map(|seen| seen.product.product_id)
                .collect(),
            other => panic!("expected sure products, got {other:?}"),
        }
    }

    fn things(look: &Look) -> &[Thing] {
        &look.scene.as_ref().unwrap().things
    }

    fn lit(look: &Look) -> Vec<&str> {
        things(look).iter().map(|thing| thing.id.as_str()).collect()
    }

    #[test]
    fn a_sure_match_shows_at_once() {
        let mut s = scanner();
        assert_eq!(sure(around(&mut s, &plain(RICE)).news), ["rice"]);
    }

    #[test]
    fn doubt_waits_for_a_steady_view() {
        let mut s = scanner();
        assert_eq!(around(&mut s, &plain(A_COLA)).news, None);
        let Some(Sighting::Unsure(choices)) = around(&mut s, &plain(A_COLA)).news else {
            panic!("expected a choice");
        };
        assert_eq!(choices.len(), 2);
        s.reset();
        assert_eq!(around(&mut s, &plain(LIGHTER)).news, None);
        assert_eq!(
            around(&mut s, &plain(LIGHTER)).news,
            Some(Sighting::Empty(None))
        );
    }

    #[test]
    fn reports_each_view_once() {
        let mut s = scanner();
        assert_eq!(sure(around(&mut s, &plain(RICE)).news), ["rice"]);
        assert_eq!(around(&mut s, &plain(RICE)).news, None);
        s.reset();
        assert_eq!(sure(around(&mut s, &plain(RICE)).news), ["rice"]);
    }

    #[test]
    fn a_product_is_found_and_lit_next_to_a_stranger() {
        let mut s = scanner();
        let look = around(
            &mut s,
            &sight(LIGHTER, [thing(RICE, LEFT), thing(LIGHTER, RIGHT)]),
        );
        assert_eq!(lit(&look), ["rice"]);
        assert_eq!(sure(look.news), ["rice"]);
    }

    #[test]
    fn two_products_come_from_left_to_right() {
        let mut s = scanner();
        let look = around(
            &mut s,
            &sight(LIGHTER, [thing(TEA, RIGHT), thing(RICE, LEFT)]),
        );
        assert_eq!(lit(&look), ["rice", "tea"]);
        assert_eq!(sure(look.news), ["rice", "tea"]);
    }

    #[test]
    fn spots_on_the_same_thing_show_one_product() {
        let mut s = scanner();
        let near_tea = [0.0, 0.0, 0.3, 0.95];
        let seen = sight(
            LIGHTER,
            [thing(RICE, LEFT), thing(RICE, LEFT), thing(near_tea, LEFT)],
        );
        assert_eq!(sure(around(&mut s, &seen).news), ["rice"]);
    }

    #[test]
    fn a_second_product_joins_after_two_looks_and_leaves_after_two() {
        let mut s = scanner();
        let one = sight(LIGHTER, [thing(RICE, LEFT)]);
        let both = sight(LIGHTER, [thing(RICE, LEFT), thing(TEA, RIGHT)]);
        assert_eq!(sure(around(&mut s, &one).news), ["rice"]);
        let first = around(&mut s, &both);
        assert_eq!((lit(&first), &first.news), (vec!["rice"], &None));
        assert_eq!(sure(around(&mut s, &both).news), ["rice", "tea"]);
        assert_eq!(around(&mut s, &one).news, None);
        assert_eq!(sure(around(&mut s, &one).news), ["rice"]);
    }

    #[test]
    fn a_flash_of_another_product_is_not_shown() {
        let mut s = scanner();
        let one = sight(LIGHTER, [thing(RICE, LEFT)]);
        let flash = sight(LIGHTER, [thing(RICE, LEFT), thing(TEA, RIGHT)]);
        around(&mut s, &one);
        for seen in [&flash, &one, &flash, &one] {
            assert_eq!(around(&mut s, seen).news, None);
        }
    }

    #[test]
    fn a_product_swapped_for_another_changes_at_once() {
        let mut s = scanner();
        around(&mut s, &sight(LIGHTER, [thing(RICE, LEFT)]));
        let look = around(&mut s, &sight(LIGHTER, [thing(TEA, LEFT)]));
        assert_eq!(sure(look.news), ["tea"]);
        assert_eq!(sure(around(&mut s, &plain(RICE)).news), ["rice"]);
    }

    #[test]
    fn a_product_stays_while_nothing_fits_better() {
        let mut s = scanner();
        around(&mut s, &sight(LIGHTER, [thing(RICE, LEFT)]));
        for _ in 0..4 {
            let look = around(&mut s, &sight(LIGHTER, [thing(FAR_RICE, LEFT)]));
            assert_eq!((lit(&look), &look.news), (vec!["rice"], &None));
        }
    }

    #[test]
    fn an_empty_view_is_reported_after_the_product_left() {
        let mut s = scanner();
        around(&mut s, &sight(LIGHTER, [thing(RICE, LEFT)]));
        let first = around(&mut s, &plain(LIGHTER));
        assert_eq!((lit(&first).len(), &first.news), (0, &None));
        assert_eq!(
            around(&mut s, &plain(LIGHTER)).news,
            Some(Sighting::Empty(None))
        );
    }

    #[test]
    fn a_closer_look_names_a_small_thing() {
        let mut s = scanner();
        let small = sight(LIGHTER, [thing(FAR_RICE, LEFT), thing(LIGHTER, RIGHT)]);
        let look = around(&mut s, &small);
        assert!(look.next.side < 0.7 && look.next.x < 0.01);
        let closer = s.observe(&plain(RICE), look.next, false);
        assert_eq!(closer.scene, None);
        assert_eq!(sure(closer.news), ["rice"]);
        // The other thing comes next.
        assert!(closer.next.x > 0.4);
        s.observe(&plain(LIGHTER), closer.next, false);

        let after = around(&mut s, &small);
        assert_eq!((lit(&after), &after.news), (vec!["rice"], &None));
    }

    /// Looks as the phone does: at the whole square or, where it was asked to, from close up.
    fn watch(
        scanner: &mut Scanner,
        whole: &Sight,
        close: impl Fn(Square) -> Sight,
        looks: usize,
    ) -> Vec<(Square, Look)> {
        let mut next = scanner.next();
        let mut seen = Vec::new();
        for _ in 0..looks {
            let look = if next == Square::WHOLE {
                around(scanner, whole)
            } else {
                scanner.observe(&close(next), next, false)
            };
            seen.push((std::mem::replace(&mut next, look.next), look));
        }
        seen
    }

    fn news(looks: &[(Square, Look)]) -> Vec<Sighting> {
        looks.iter().filter_map(|(_, l)| l.news.clone()).collect()
    }

    fn close_ups(looks: &[(Square, Look)]) -> Vec<Square> {
        let squares = looks.iter().map(|(square, _)| *square);
        squares.filter(|square| square.side < 1.0).collect()
    }

    /// The square with something in the middle that is clear only from close up.
    fn close(values: [f32; 4]) -> Sight {
        sight(LIGHTER, [thing(values, 2..8)])
    }

    #[test]
    fn whole_and_closer_looks_take_turns_while_nothing_is_named() {
        let mut s = scanner();
        let looks = watch(&mut s, &plain(LIGHTER), |_| plain(LIGHTER), 8);
        let is_close: Vec<bool> = looks.iter().map(|(q, _)| q.side < 1.0).collect();
        assert_eq!(
            is_close,
            [false, true, false, true, false, true, false, true]
        );
    }

    #[test]
    fn both_parts_of_the_middle_are_tried_without_an_outline() {
        let mut s = scanner();
        let looks = watch(&mut s, &plain(LIGHTER), |_| plain(LIGHTER), 8);
        let sides: Vec<f32> = close_ups(&looks).iter().map(|q| q.side).collect();
        assert_eq!(sides, [0.55, 0.34, 0.55, 0.34]);
        for only in [0.55, 0.34] {
            let mut s = scanner();
            let there = |square: Square| {
                let is_it = (square.side - only).abs() < 0.1;
                plain(if is_it { RICE } else { LIGHTER })
            };
            let looks = watch(&mut s, &plain(LIGHTER), there, 8);
            assert_eq!(sure(news(&looks).pop()), ["rice"]);
        }
    }

    #[test]
    fn a_small_thing_off_the_middle_gets_its_turn_and_is_named() {
        let mut s = scanner();
        let corner = sight(LIGHTER, [thing(LIGHTER, 8..10)]);
        let there = |square: Square| plain(if square.x > 0.4 { RICE } else { LIGHTER });
        let looks = watch(&mut s, &corner, there, 6);
        assert_eq!(sure(news(&looks).pop()), ["rice"]);
    }

    #[test]
    fn a_second_closer_look_follows_only_when_the_first_shows_something_small() {
        let mut s = scanner();
        let small = |square: Square| {
            if square.side < 0.33 {
                close(RICE)
            } else {
                sight(LIGHTER, [thing(LIGHTER, 0..2)])
            }
        };
        let looks = watch(&mut s, &plain(LIGHTER), small, 3);
        assert!(looks[2].0.side < looks[1].0.side);
        assert_eq!(sure(news(&looks).pop()), ["rice"]);

        let mut s = scanner();
        let never = |_| sight(LIGHTER, [thing(LIGHTER, 0..2)]);
        let looks = watch(&mut s, &plain(LIGHTER), never, 9);
        assert_eq!(close_ups(&looks).len(), 6);
    }

    #[test]
    fn a_product_seen_only_from_close_up_stays_and_so_does_its_light() {
        let mut s = scanner();
        let looks = watch(&mut s, &plain(LIGHTER), |_| close(RICE), 24);
        assert_eq!(news(&looks).len(), 1);
        for (square, look) in &looks[2..] {
            assert_eq!(look.scene.is_some(), *square == Square::WHOLE);
            if look.scene.is_some() {
                assert_eq!(lit(look), ["rice"]);
                assert!(!things(look)[0].is_outlined);
            }
        }
        assert!(close_ups(&looks).iter().all(|q| q.side <= 0.75));

        let looks = watch(&mut s, &plain(LIGHTER), |_| plain(LIGHTER), 16);
        assert_eq!(news(&looks), [Sighting::Empty(None)]);
    }

    #[test]
    fn a_product_that_no_look_outlines_goes_too() {
        let mut s = scanner();
        let looks = watch(&mut s, &plain(LIGHTER), |_| plain(RICE), 24);
        assert_eq!(news(&looks).len(), 1);
        let looks = watch(&mut s, &plain(LIGHTER), |_| plain(LIGHTER), 16);
        assert_eq!(news(&looks), [Sighting::Empty(None)]);
    }

    #[test]
    fn a_product_seen_only_from_close_up_is_lit_where_a_whole_look_outlines_it() {
        let mut s = scanner();
        let small = sight(LIGHTER, [thing([0.0, 0.86, 0.5, 0.0], 3..6)]);
        watch(&mut s, &small, |_| close(RICE), 3);
        let moved = sight(LIGHTER, [thing(LIGHTER, 3..7)]);
        let looks = watch(&mut s, &moved, |_| close(RICE), 1);
        let seen = &things(&looks[0].1)[0];
        assert_eq!((seen.id.as_str(), seen.is_outlined), ("rice", true));
        assert_eq!(Some(&seen.mask), moved.spots[0].as_ref().map(|s| &s.mask));
    }

    #[test]
    fn a_product_seen_only_from_close_up_is_replaced_at_once() {
        let mut s = scanner();
        let small = sight(LIGHTER, [thing(LIGHTER, 3..7)]);
        watch(&mut s, &small, |_| close(RICE), 6);
        let swapped = sight(LIGHTER, [thing(TEA, 3..7)]);
        assert_eq!(sure(around(&mut s, &swapped).news), ["tea"]);
    }

    #[test]
    fn two_products_seen_only_from_close_up_both_stay() {
        let mut s = scanner();
        let small = sight(LIGHTER, [thing(LIGHTER, 0..3), thing(LIGHTER, 7..10)]);
        let there = |square: Square| plain(if square.x < 0.3 { RICE } else { TEA });
        let looks = watch(&mut s, &small, there, 40);
        let mut names = sure(news(&looks).pop());
        names.sort();
        assert_eq!(names, ["rice", "tea"]);
        assert_eq!(news(&looks).len(), 2);
    }

    #[test]
    fn packs_without_an_outline_of_their_own_are_not_counted() {
        let mut s = scanner();
        let small = sight(LIGHTER, [thing(LIGHTER, 0..3), thing(LIGHTER, 7..10)]);
        let looks = watch(&mut s, &small, |_| plain(RICE), 30);
        let counted: Vec<_> = news(&looks).iter().map(counts).collect();
        assert_eq!(counted, [[1]]);
    }

    #[test]
    fn an_old_name_goes_whatever_lies_there_instead() {
        let mut s = scanner();
        changes(&mut s, &sight(LIGHTER, [thing(RICE, LEFT)]), 3);
        // Never the same for long enough to call it a stranger.
        let news: Vec<_> = (0..8)
            .map(|at| {
                let values = if at % 2 == 0 { LIGHTER } else { NOTHING_LIKE };
                around(&mut s, &sight(LIGHTER, [thing(values, LEFT)])).news
            })
            .collect();
        let at = news.iter().position(Option::is_some);
        assert_eq!(at, Some(POLICY.settle_looks + POLICY.stale_looks - 2));
        assert_eq!(news.into_iter().flatten().count(), 1);
    }

    #[test]
    fn a_product_that_whole_looks_lose_is_found_again_from_close_up() {
        let mut s = scanner();
        let rice = sight(LIGHTER, [thing(RICE, LEFT)]);
        watch(&mut s, &rice, |_| plain(LIGHTER), 4);
        let blurred = sight(LIGHTER, [thing(LIGHTER, LEFT)]);
        let looks = watch(&mut s, &blurred, |_| close(RICE), 16);
        assert_eq!(news(&looks), []);
        assert_eq!(lit(&around(&mut s, &blurred)), ["rice"]);
    }

    #[test]
    fn two_packs_that_whole_looks_lose_stay_two() {
        let mut s = scanner();
        let two = sight(LIGHTER, [thing(RICE, LEFT), thing(RICE, RIGHT)]);
        watch(&mut s, &two, |_| plain(LIGHTER), 4);
        let blurred = sight(LIGHTER, [thing(LIGHTER, LEFT), thing(LIGHTER, RIGHT)]);
        assert_eq!(news(&watch(&mut s, &blurred, |_| close(RICE), 12)), []);
        assert_eq!(news(&watch(&mut s, &two, |_| close(RICE), 6)), []);
    }

    #[test]
    fn nothing_else_lies_where_a_product_is_until_a_closer_look_has_told() {
        let mut s = scanner();
        let rice = sight(LIGHTER, [thing(RICE, LEFT)]);
        watch(&mut s, &rice, |_| plain(LIGHTER), 4);
        let another = sight(LIGHTER, [thing(LIGHTER, LEFT)]);
        let looks = watch(&mut s, &another, |_| plain(LIGHTER), 3);
        let elsewhere = |look: &Look| {
            let scene = look.scene.as_ref()?;
            Some(scene.things.len() + scene.others.len())
        };
        let seen: Vec<_> = looks.iter().map(|(_, look)| elsewhere(look)).collect();
        assert_eq!(seen, [Some(0), None, Some(1)]);
    }

    #[test]
    fn a_product_that_has_gone_is_told_in_three_looks() {
        let mut s = scanner();
        let rice = sight(LIGHTER, [thing(RICE, LEFT)]);
        watch(&mut s, &rice, |_| plain(LIGHTER), 4);
        let looks = watch(&mut s, &plain(LIGHTER), |_| plain(LIGHTER), 3);
        assert_eq!(close_ups(&looks).len(), 1);
        assert_eq!(news(&looks), [Sighting::Empty(None)]);
    }

    #[test]
    fn an_untaught_thing_is_called_unknown_and_its_light_stays() {
        let mut s = scanner();
        let strange = sight(LIGHTER, [thing(LIGHTER, RIGHT)]);
        let looks = watch(&mut s, &strange, |_| close(LIGHTER), 20);
        assert_eq!(news(&looks), [Sighting::Unknown(None)]);
        let scenes: Vec<&Look> = looks
            .iter()
            .map(|(_, look)| look)
            .filter(|look| look.scene.is_some())
            .collect();
        assert!(scenes[2..].iter().all(|l| kinds(l) == [Kind::Stranger]));
    }

    #[test]
    fn a_product_in_view_leaves_more_whole_looks_between_closer_ones() {
        let mut s = scanner();
        let both = sight(LIGHTER, [thing(RICE, LEFT), thing(LIGHTER, RIGHT)]);
        let looks = watch(&mut s, &both, |_| close(LIGHTER), 12);
        assert!(close_ups(&looks).len() < 6);
        assert_eq!(sure(news(&looks).pop()), ["rice"]);
    }

    /// Shows something small, so that a second closer look follows, and still no name.
    fn small_and_strange(_: Square) -> Sight {
        sight(LIGHTER, [thing(LIGHTER, 0..2)])
    }

    #[test]
    fn a_weak_likeness_is_not_called_unknown_first() {
        let mut s = scanner();
        let blurred = sight(LIGHTER, [thing([0.0, 0.74, 0.67, 0.0], LEFT)]);
        let looks = watch(&mut s, &blurred, small_and_strange, 16);
        assert!(
            matches!(news(&looks).as_slice(), [Sighting::Guess(_)]),
            "got {:?}",
            news(&looks)
        );
    }

    #[test]
    fn closer_looks_from_before_a_thing_came_do_not_count_for_it() {
        let mut s = scanner();
        watch(&mut s, &plain(LIGHTER), small_and_strange, 9);
        assert_eq!(s.missed_close, 2);
        let look = around(&mut s, &sight(LIGHTER, [thing(TEA_STAIN, RIGHT)]));
        assert!(things(&look).is_empty());
    }

    #[test]
    fn a_stranger_that_only_closer_looks_outline_takes_the_old_name_away() {
        let mut s = scanner();
        let rice = sight(LIGHTER, [thing(RICE, LEFT)]);
        watch(&mut s, &rice, |_| plain(LIGHTER), 4);
        let looks = watch(&mut s, &plain(LIGHTER), |_| close(LIGHTER), 12);
        assert_eq!(news(&looks), [Sighting::Unknown(None)]);
        let looks = watch(&mut s, &plain(LIGHTER), |_| plain(LIGHTER), 8);
        assert_eq!(news(&looks), [Sighting::Empty(None)]);
    }

    #[test]
    fn a_product_without_an_outline_stays_when_another_is_put_down_elsewhere() {
        let mut s = scanner();
        watch(&mut s, &plain(LIGHTER), |_| plain(RICE), 4);
        let corner = sight(LIGHTER, [thing(TEA, 8..10)]);
        let looks = watch(&mut s, &corner, |_| plain(RICE), 12);
        let mut names = sure(news(&looks).pop());
        names.sort();
        assert_eq!(names, ["rice", "tea"]);

        let mut s = scanner();
        watch(&mut s, &plain(LIGHTER), |_| plain(RICE), 4);
        let there = sight(LIGHTER, [thing(TEA, 2..8)]);
        let looks = watch(&mut s, &there, |_| plain(TEA), 12);
        assert_eq!(sure(news(&looks).pop()), ["tea"]);
    }

    #[test]
    fn a_second_pack_seen_once_does_not_count_after_a_closer_look_elsewhere() {
        let mut s = scanner();
        let one = sight(LIGHTER, [thing(RICE, LEFT), thing(LIGHTER, 8..10)]);
        let looks = watch(&mut s, &one, |_| plain(LIGHTER), 6);
        assert_eq!(counts(&news(&looks)[0]), [1]);
        let false_pack = sight(
            LIGHTER,
            [thing(RICE, LEFT), thing(RICE, 5..9), thing(LIGHTER, 9..10)],
        );
        for _ in 0..3 {
            let mut next = around(&mut s, &false_pack).next;
            while next != Square::WHOLE {
                let look = s.observe(&plain(TEA), next, false);
                if let Some(news) = &look.news {
                    let Sighting::Sure { products, .. } = news else {
                        panic!("expected sure products, got {news:?}");
                    };
                    assert!(products.iter().all(|seen| seen.count == 1));
                }
                next = look.next;
            }
            watch(&mut s, &one, |_| plain(TEA), 3);
        }
    }

    #[test]
    fn a_light_stays_until_a_closer_look_has_missed_the_product() {
        let mut s = scanner();
        let like_rice = |score: f32| {
            let other = (1.0 - score * score).sqrt();
            sight(LIGHTER, [thing([0.0, other, score, 0.0], LEFT)])
        };
        let there = sight(LIGHTER, [thing(RICE, 0..7)]);
        let looks = watch(&mut s, &like_rice(0.5), |_| there.clone(), 2);
        assert_eq!(sure(news(&looks).pop()), ["rice"]);
        // Whole looks tell it only now and then.
        for score in [0.6, 0.6, 0.6, 0.3, 0.3, 0.3, 0.6, 0.6, 0.6, 0.3] {
            let look = around(&mut s, &like_rice(score));
            assert_eq!(lit(&look), ["rice"]);
            if look.next != Square::WHOLE {
                s.observe(&there, look.next, false);
            }
        }
        for (_, look) in watch(&mut s, &plain(LIGHTER), |_| plain(LIGHTER), 12)
            .iter()
            .skip_while(|(square, _)| *square == Square::WHOLE)
        {
            assert!(look.scene.is_none() || lit(look).is_empty());
        }
    }

    #[test]
    fn a_name_from_the_whole_picture_gets_the_outline_of_the_same_look() {
        let mut s = scanner();
        // The product lies off the middle, so nothing is outlined there.
        let there = |_| {
            let empty = [const { None }; 4];
            let beside = thing([0.0, 0.8, 0.6, 0.0], LEFT);
            Sight {
                whole: embedding(RICE),
                spots: std::iter::once(Some(beside)).chain(empty).collect(),
            }
        };
        let looks = watch(&mut s, &plain(LIGHTER), there, 3);
        assert_eq!(sure(news(&looks).pop()), ["rice"]);
        assert_eq!(lit(&looks[2].1), ["rice"]);
    }

    #[test]
    fn a_closer_look_from_before_a_reset_is_ignored() {
        let mut s = scanner();
        let next = around(&mut s, &sight(LIGHTER, [thing(FAR_RICE, LEFT)])).next;
        s.reset();
        assert_eq!(s.observe(&plain(RICE), next, false).news, None);
    }

    #[test]
    fn a_stranger_is_lit_once_it_lies_still() {
        let mut s = scanner();
        let strange = sight(LIGHTER, [thing(LIGHTER, RIGHT)]);
        let mut lights = Vec::new();
        for _ in 0..3 {
            let look = around(&mut s, &strange);
            lights.push(things(&look).len());
        }
        assert_eq!(lights, [0, 0, 1]);
        let look = around(&mut s, &strange);
        assert!(things(&look).iter().all(|t| t.kind == Kind::Stranger));
        assert!(things(&around(&mut s, &plain(LIGHTER))).is_empty());
    }

    #[test]
    fn a_thing_in_doubt_is_not_lit_as_a_product() {
        let mut s = scanner();
        let doubtful = sight(LIGHTER, [thing(A_COLA, RIGHT)]);
        changes(&mut s, &doubtful, 3);
        let look = around(&mut s, &doubtful);
        let kinds: Vec<Kind> = things(&look).iter().map(|t| t.kind).collect();
        assert_eq!(kinds, [Kind::Doubtful]);
    }

    fn kinds(look: &Look) -> Vec<Kind> {
        things(look).iter().map(|thing| thing.kind).collect()
    }

    #[test]
    fn the_light_agrees_with_the_card_while_the_likeness_wavers() {
        let mut s = scanner();
        let like_rice = |score: f32| {
            let other = (1.0 - score * score).sqrt();
            sight(LIGHTER, [thing([0.0, other, score, 0.0], LEFT)])
        };
        changes(&mut s, &like_rice(0.67), 6);
        let mut seen = Vec::new();
        for score in [0.67, 0.62, 0.67, 0.62, 0.5, 0.5, 0.5, 0.5, 0.62, 0.62, 0.62] {
            for _ in 0..3 {
                let light = kinds(&around(&mut s, &like_rice(score)));
                let card = match s.shown {
                    Some(Sighting::Guess(_)) => Kind::Doubtful,
                    _ => Kind::Stranger,
                };
                assert_eq!(light, [card]);
                seen.push(card);
            }
        }
        seen.dedup();
        assert_eq!(seen, [Kind::Doubtful, Kind::Stranger]);
    }

    #[test]
    fn what_lies_beside_a_product_is_not_lit_but_counts() {
        let mut s = scanner();
        let both = sight(RICE, [thing(RICE, LEFT), thing(LIGHTER, RIGHT)]);
        changes(&mut s, &both, 4);
        let scene = around(&mut s, &both).scene.unwrap();
        assert_eq!((scene.things.len(), scene.others.len()), (1, 1));
        let alone = sight(RICE, [thing(RICE, LEFT)]);
        let scene = around(&mut s, &alone).scene.unwrap();
        assert!(scene.others.is_empty());
    }

    #[test]
    fn a_patterned_counter_is_not_lit() {
        let mut s = scanner();
        let everywhere = Mask::new(vec![1.0; SIDE * SIDE]).unwrap();
        let counter = Spot {
            mask: everywhere,
            ..thing(LIGHTER, LEFT)
        };
        let counter = sight(LIGHTER, [counter]);
        for _ in 0..4 {
            assert!(things(&around(&mut s, &counter)).is_empty());
        }
    }

    /// Every change in a row of looks at the whole square.
    fn changes(scanner: &mut Scanner, sight: &Sight, looks: usize) -> Vec<Sighting> {
        let mut news = Vec::new();
        for _ in 0..looks {
            news.extend(around(scanner, sight).news);
        }
        news
    }

    fn counts(sighting: &Sighting) -> Vec<usize> {
        match sighting {
            Sighting::Sure { products, .. } => products.iter().map(|seen| seen.count).collect(),
            other => panic!("expected sure products, got {other:?}"),
        }
    }

    fn doubts(sighting: &Sighting) -> Vec<Vec<&str>> {
        match sighting {
            Sighting::Sure { doubtful, .. } => doubtful
                .iter()
                .map(|thing| thing.iter().map(|c| c.product_id.as_str()).collect())
                .collect(),
            other => panic!("expected sure products, got {other:?}"),
        }
    }

    #[test]
    fn a_stranger_is_unknown_once_it_has_stayed() {
        let mut s = scanner();
        let strange = sight(LIGHTER, [thing(LIGHTER, RIGHT)]);
        assert_eq!(changes(&mut s, &strange, 3), []);
        assert_eq!(changes(&mut s, &strange, 3), [Sighting::Unknown(None)]);
        assert_eq!(changes(&mut s, &plain(LIGHTER), 4), [Sighting::Empty(None)]);
    }

    #[test]
    fn what_lay_beside_a_product_is_not_news_when_the_product_goes() {
        let mut s = scanner();
        let both = sight(LIGHTER, [thing(RICE, LEFT), thing(LIGHTER, RIGHT)]);
        changes(&mut s, &both, 4);
        let left = sight(LIGHTER, [thing(LIGHTER, RIGHT)]);
        assert_eq!(changes(&mut s, &left, 8), [Sighting::Empty(None)]);
        // Only something at another place is.
        let another = sight(LIGHTER, [thing(LIGHTER, LEFT), thing(LIGHTER, RIGHT)]);
        assert_eq!(changes(&mut s, &another, 8), [Sighting::Unknown(None)]);
    }

    #[test]
    fn a_hand_in_front_of_a_product_changes_nothing() {
        let mut s = scanner();
        let rice = sight(LIGHTER, [thing(RICE, LEFT)]);
        changes(&mut s, &rice, 3);
        assert_eq!(
            changes(&mut s, &sight(LIGHTER, [thing(LIGHTER, LEFT)]), 3),
            []
        );
        assert_eq!(changes(&mut s, &rice, 3), []);
    }

    #[test]
    fn two_packs_of_one_product_are_counted_and_lit() {
        let mut s = scanner();
        let one = sight(LIGHTER, [thing(RICE, LEFT)]);
        let two = sight(LIGHTER, [thing(RICE, LEFT), thing(RICE, RIGHT)]);
        assert_eq!(counts(&changes(&mut s, &one, 3)[0]), [1]);
        let news = changes(&mut s, &two, 3);
        assert_eq!(news.iter().map(counts).collect::<Vec<_>>(), [[2]]);
        assert_eq!(lit(&around(&mut s, &two)), ["rice", "rice 1"]);
        let news = changes(&mut s, &one, 4);
        assert_eq!(news.iter().map(counts).collect::<Vec<_>>(), [[1]]);
    }

    #[test]
    fn a_part_of_a_pack_is_no_second_pack() {
        let mut s = scanner();
        for part in [0..2, 2..6, 6..8] {
            let seen = sight(LIGHTER, [thing(RICE, LEFT), thing(RICE, part)]);
            for news in changes(&mut s, &seen, 4) {
                assert_eq!(counts(&news), [1]);
            }
        }
    }

    #[test]
    fn a_doubtful_thing_is_offered_beside_a_sure_one() {
        let mut s = scanner();
        let seen = sight(LIGHTER, [thing(RICE, LEFT), thing(A_COLA, RIGHT)]);
        let news = changes(&mut s, &seen, 8);
        assert_eq!(news.len(), 2);
        assert!(doubts(&news[0]).is_empty());
        assert_eq!(doubts(&news[1]), [["cola-zero", "cola"]]);
        let news = changes(&mut s, &sight(LIGHTER, [thing(RICE, LEFT)]), 4);
        assert_eq!(news.len(), 1);
        assert!(doubts(&news[0]).is_empty());
    }

    #[test]
    fn a_thing_that_looks_like_nothing_we_know_is_left_out_beside_a_sure_one() {
        let mut s = scanner();
        let seen = sight(LIGHTER, [thing(RICE, LEFT), thing(LIGHTER, RIGHT)]);
        assert_eq!(changes(&mut s, &seen, 8).len(), 1);
    }

    #[test]
    fn a_weak_likeness_is_asked_about_after_a_few_looks() {
        let mut s = scanner();
        // Like rice, but less than a product in doubt.
        let blurred = sight(LIGHTER, [thing([0.0, 0.74, 0.67, 0.0], LEFT)]);
        assert_eq!(changes(&mut s, &blurred, 2), []);
        let news = changes(&mut s, &blurred, 6);
        let [Sighting::Guess(guess)] = news.as_slice() else {
            panic!("expected a guess, got {news:?}");
        };
        assert_eq!(guess.len(), 1);
        assert_eq!(guess[0].product_id, "rice");
        let clear = sight(LIGHTER, [thing(RICE, LEFT)]);
        assert_eq!(sure(changes(&mut s, &clear, 3).pop()), ["rice"]);
    }

    #[test]
    fn a_guess_stays_while_the_likeness_wavers() {
        let mut s = scanner();
        let like_rice = |score: f32| {
            let other = (1.0 - score * score).sqrt();
            sight(LIGHTER, [thing([0.0, other, score, 0.0], LEFT)])
        };
        let news = changes(&mut s, &like_rice(0.67), 6);
        assert!(matches!(news.as_slice(), [Sighting::Guess(_)]));
        for _ in 0..5 {
            assert_eq!(changes(&mut s, &like_rice(0.62), 6), []);
            assert_eq!(changes(&mut s, &like_rice(0.67), 6), []);
        }
        let news = changes(&mut s, &like_rice(0.5), 8);
        assert_eq!(news, [Sighting::Unknown(None)]);
        // It takes a clear likeness to bring it back.
        assert_eq!(changes(&mut s, &like_rice(0.62), 8), []);
    }

    #[test]
    fn a_weak_likeness_without_an_outline_is_asked_about_too() {
        let news = changes(&mut scanner(), &plain([0.0, 0.74, 0.67, 0.0]), 8);
        assert!(
            matches!(news.last(), Some(Sighting::Guess(_))),
            "got {news:?}"
        );
    }

    #[test]
    fn a_small_stranger_may_be_too_far_away() {
        let mut s = scanner();
        let as_high_as = |rows: usize| {
            let is_on = |at: usize| at % SIDE < 2 && at / SIDE < rows;
            let pixels = (0..SIDE * SIDE).map(|at| if is_on(at) { 1.0 } else { 0.0 });
            Spot {
                embedding: embedding(LIGHTER),
                mask: Mask::new(pixels.collect()).unwrap(),
            }
        };
        let news = changes(&mut s, &sight(LIGHTER, [as_high_as(2)]), 6);
        assert_eq!(news, [Sighting::Unknown(None)]);
        s.reset();
        let small = as_high_as(1);
        let news = changes(&mut s, &sight(LIGHTER, [small.clone()]), 6);
        assert_eq!(news, [Sighting::Unknown(Some(Hint::TooFar))]);
        s.reset();
        // Left behind by a product, it is nothing to look at.
        changes(
            &mut s,
            &sight(LIGHTER, [thing(RICE, RIGHT), small.clone()]),
            4,
        );
        let news = changes(&mut s, &sight(LIGHTER, [small]), 4);
        assert_eq!(news, [Sighting::Empty(None)]);
    }

    #[test]
    fn a_dark_picture_is_named_as_the_reason() {
        let mut s = scanner();
        let in_the_dark = |s: &mut Scanner, sight: &Sight| {
            let looks = (0..8).map(|_| s.observe(sight, Square::WHOLE, true).news);
            looks.flatten().collect::<Vec<_>>()
        };
        let too_dark = Some(Hint::TooDark);
        assert_eq!(
            in_the_dark(&mut s, &plain(LIGHTER)),
            [Sighting::Empty(too_dark)]
        );
        assert_eq!(
            in_the_dark(&mut s, &sight(LIGHTER, [thing(LIGHTER, LEFT)])),
            [Sighting::Unknown(too_dark)]
        );
        assert_eq!(sure(in_the_dark(&mut s, &plain(RICE)).pop()), ["rice"]);
    }

    /// A product on the counter: where its left upper corner lies, in shares of the square.
    type Placed = ([f32; 4], [f32; 2]);

    const PACK: [f32; 2] = [0.18, 0.28];

    /// What the camera makes of these packs in a part of the square. Far away it sees those of one
    /// product that are `as_one` as one thing.
    fn counter(packs: &[Placed], square: Square, as_one: bool) -> Sight {
        const FINE: usize = 48;
        let is_on = |[left, top]: [f32; 2], at: usize| {
            let share = |at: usize| (share_of(at) + 0.5) / share_of(FINE) * square.side;
            let (x, y) = (square.x + share(at % FINE), square.y + share(at / FINE));
            (left..left + PACK[0]).contains(&x) && (top..top + PACK[1]).contains(&y)
        };
        let is_far = as_one && square == Square::WHOLE;
        let spots = packs.iter().filter_map(|(values, place)| {
            let is_same = |other: &[f32; 4]| other.map(f32::to_bits) == values.map(f32::to_bits);
            let places = packs.iter().filter(|(other, _)| is_far && is_same(other));
            let places: Vec<[f32; 2]> = places.map(|(_, at)| *at).chain([*place]).collect();
            let pixel = |at: usize| f32::from(u8::from(places.iter().any(|p| is_on(*p, at))));
            let mask = Mask::new((0..FINE * FINE).map(pixel).collect()).unwrap();
            (mask.cover() > 0.01).then(|| Spot {
                embedding: embedding(*values),
                mask,
            })
        });
        sight(LIGHTER, spots)
    }

    /// The counts at the end, by product, and the lights that are on.
    fn watched(
        scanner: &mut Scanner,
        packs: &[Placed],
        as_one: bool,
        looks: usize,
    ) -> (Vec<(String, usize)>, usize) {
        let mut next = scanner.next();
        let mut lights = 0;
        for _ in 0..looks {
            let look = scanner.observe(&counter(packs, next, as_one), next, false);
            lights = look.scene.map_or(lights, |scene| scene.things.len());
            next = look.next;
        }
        let Sighting::Sure { products, .. } = scanner.products_in_view() else {
            return (Vec::new(), lights);
        };
        let count = |seen: Seen| (seen.product.product_id, seen.count);
        let mut counts: Vec<(String, usize)> = products.into_iter().map(count).collect();
        counts.sort();
        (counts, lights)
    }

    fn told(counts: &[(&str, usize)]) -> (Vec<(String, usize)>, usize) {
        let all = counts.iter().map(|(_, count)| count).sum();
        let named = counts.iter().map(|(id, count)| ((*id).to_owned(), *count));
        (named.collect(), all)
    }

    #[test]
    fn every_pack_is_counted_and_lit_by_the_second_look() {
        let mut row = Vec::new();
        for (count, left) in [0.02, 0.21, 0.4, 0.59].into_iter().enumerate() {
            row.push((RICE, [left, 0.3]));
            let seen = watched(&mut scanner(), &row, false, 2);
            assert_eq!(seen.0, told(&[("rice", count + 1)]).0);
            let seen = watched(&mut scanner(), &row, false, 12);
            assert_eq!(seen, told(&[("rice", count + 1)]));
        }
    }

    #[test]
    fn packs_of_two_products_are_counted_apart() {
        let packs = [
            (RICE, [0.1, 0.1]),
            (TEA, [0.3, 0.1]),
            (RICE, [0.5, 0.1]),
            (TEA, [0.1, 0.5]),
            (LIGHTER, [0.5, 0.5]),
        ];
        let seen = watched(&mut scanner(), &packs[..3], false, 12);
        assert_eq!(seen, told(&[("rice", 2), ("tea", 1)]));
        let seen = watched(&mut scanner(), &packs, false, 12);
        assert_eq!(seen, told(&[("rice", 2), ("tea", 2)]));
    }

    #[test]
    fn closer_looks_tell_packs_apart_that_look_like_one_thing() {
        for packs in [
            vec![(RICE, [0.2, 0.3]), (RICE, [0.4, 0.3])],
            vec![(RICE, [0.3, 0.1]), (RICE, [0.3, 0.4])],
            vec![(RICE, [0.1, 0.3]), (RICE, [0.3, 0.3]), (RICE, [0.5, 0.3])],
        ] {
            let seen = watched(&mut scanner(), &packs, true, 20);
            assert_eq!(seen, told(&[("rice", packs.len())]));
        }
    }

    #[test]
    fn a_moving_phone_does_not_raise_the_count() {
        let mut s = scanner();
        for step in 0..40_u8 {
            let left = 0.4 + 0.3 * (f32::from(step) * 0.7).sin();
            let (counts, _) = watched(&mut s, &[(RICE, [left, 0.3])], false, 1);
            assert_eq!(counts, told(&[("rice", 1)]).0, "{step}");
        }
    }

    #[test]
    fn a_pack_that_is_put_down_or_taken_away_changes_the_count_soon() {
        let mut s = scanner();
        let two = [(RICE, [0.2, 0.3]), (RICE, [0.5, 0.3])];
        assert_eq!(watched(&mut s, &two[..1], false, 8), told(&[("rice", 1)]));
        assert_eq!(watched(&mut s, &two, false, 4), told(&[("rice", 2)]));
        assert_eq!(watched(&mut s, &two, false, 8), told(&[("rice", 2)]));
        assert_eq!(watched(&mut s, &two[1..], false, 5), told(&[("rice", 1)]));
    }

    #[test]
    fn a_pack_that_a_hand_covered_is_still_one() {
        for (hidden, left) in [(1, 0.4), (4, 0.45), (12, 0.2)] {
            let mut s = scanner();
            watched(&mut s, &[(RICE, [0.4, 0.3])], false, 8);
            watched(&mut s, &[(LIGHTER, [0.4, 0.3])], false, hidden);
            watched(&mut s, &[], false, hidden);
            for look in 0..12 {
                let (counts, _) = watched(&mut s, &[(RICE, [left, 0.3])], false, 1);
                assert!(counts.iter().all(|(_, count)| *count == 1), "{look}");
            }
            let seen = watched(&mut s, &[(RICE, [left, 0.3])], false, 1);
            assert_eq!(seen, told(&[("rice", 1)]));
        }
    }

    #[test]
    fn next_to_a_sure_pack_another_one_needs_less() {
        let blurred = [0.0, 0.75, 0.66, 0.0];
        let brighter = [0.0, 0.5, 0.86, 0.0];
        let differs = [0.3, 0.0, 0.6, 0.55];
        let counted = |other: [f32; 4]| {
            let mut s = scanner();
            let two = sight(LIGHTER, [thing(brighter, LEFT), thing(other, RIGHT)]);
            changes(&mut s, &two, 6).last().map(counts)
        };
        assert_eq!(counted(blurred), Some(vec![2]));
        assert_eq!(counted(differs), Some(vec![1]));
    }
}
