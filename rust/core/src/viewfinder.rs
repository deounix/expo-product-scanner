use crate::{
    Sight,
    light::{Kind, Scene, Thing},
};

/// Looks that have to agree before the user hears about it.
const STEADY_LOOKS: usize = 3;

/// What would be on a teaching photo.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Framing {
    Empty,
    OneThing,
    SeveralThings,
}

#[derive(Debug, PartialEq)]
pub struct Aim {
    /// Only when it differs from the last one returned.
    pub news: Option<Framing>,
    pub scene: Scene,
}

/// Watches the square while the user lines a product up for a teaching photo.
#[derive(Debug, Default)]
pub struct Viewfinder {
    last: Option<(Framing, usize)>,
    told: Option<Framing>,
}

impl Viewfinder {
    pub fn observe(&mut self, sight: &Sight) -> Aim {
        let things = sight.things();
        let framing = match things.len() {
            0 => Framing::Empty,
            1 => Framing::OneThing,
            _ => Framing::SeveralThings,
        };
        let looks = match self.last {
            Some((last, looks)) if last == framing => looks + 1,
            _ => 1,
        };
        self.last = Some((framing, looks));
        let is_news = looks >= STEADY_LOOKS && self.told != Some(framing);
        if is_news {
            self.told = Some(framing);
        }

        let has_subject = sight.subject().is_some();
        let numbered = things.into_iter().enumerate();
        let lit = numbered
            .filter(|(_, mask)| !mask.runs_off())
            .map(|(at, mask)| Thing {
                id: at.to_string(),
                kind: if has_subject && at == 0 {
                    Kind::Product
                } else {
                    Kind::Stranger
                },
                mask: mask.clone(),
                is_outlined: true,
            });
        Aim {
            news: is_news.then_some(framing),
            scene: Scene {
                things: lit.collect(),
                ..Scene::default()
            },
        }
    }

    pub fn reset(&mut self) {
        *self = Self::default();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Embedding, Mask, Spot};

    fn spot(columns: std::ops::Range<usize>) -> Spot {
        let pixels = (0..64).map(|at| {
            if columns.contains(&(at % 8)) {
                1.0
            } else {
                0.0
            }
        });
        Spot {
            embedding: Embedding::new(vec![1.0, 0.0]).unwrap(),
            mask: Mask::new(pixels.collect()).unwrap(),
        }
    }

    fn sight(spots: [Option<Spot>; 3]) -> Sight {
        Sight {
            whole: Embedding::new(vec![1.0, 0.0]).unwrap(),
            spots: spots.into(),
        }
    }

    #[test]
    fn a_second_thing_is_news_once_it_stays() {
        let alone = sight([None, Some(spot(2..5)), None]);
        let crowded = sight([None, Some(spot(2..5)), Some(spot(6..8))]);
        let mut finder = Viewfinder::default();
        let mut news = Vec::new();
        for seen in [
            &alone, &alone, &alone, &alone, &crowded, &alone, &crowded, &crowded, &crowded,
        ] {
            news.push(finder.observe(seen).news);
        }
        let heard: Vec<_> = news.iter().flatten().collect();
        assert_eq!(heard, [&Framing::OneThing, &Framing::SeveralThings]);
        assert_eq!(news.last(), Some(&Some(Framing::SeveralThings)));
    }

    #[test]
    fn what_fills_the_square_is_not_lit_and_not_missing() {
        let full = sight([None, Some(spot(0..8)), None]);
        let mut finder = Viewfinder::default();
        let aims = [&full; STEADY_LOOKS].map(|seen| finder.observe(seen));
        assert!(aims.iter().all(|aim| aim.scene.things.is_empty()));
        assert_eq!(
            aims.last().and_then(|aim| aim.news),
            Some(Framing::OneThing)
        );
    }

    #[test]
    fn only_the_thing_in_the_middle_is_the_product() {
        let mut finder = Viewfinder::default();
        let mut kinds = |spots| {
            let things = finder.observe(&sight(spots)).scene.things;
            things.iter().map(|t| t.kind).collect::<Vec<_>>()
        };
        assert_eq!(
            kinds([spot(1..2), spot(3..5), spot(6..7)].map(Some)),
            [Kind::Product, Kind::Stranger, Kind::Stranger]
        );
        assert_eq!(kinds([Some(spot(1..2)), None, None]), [Kind::Stranger]);
    }
}
