use crate::Mask;

/// What the scanner makes of a thing that is lit.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    /// A product, beyond doubt. While teaching, the one the photo is about.
    Product,
    /// It could be one of a few products.
    Doubtful,
    Stranger,
}

/// Everything a look at the square has to say about the lights.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Scene {
    /// All that should be lit.
    pub things: Vec<Thing>,
    /// Where something else lies. It may be a product that this look missed.
    pub others: Vec<Mask>,
}

/// Something that should be lit, as a look saw it.
#[derive(Clone, Debug, PartialEq)]
pub struct Thing {
    /// Stays the same from look to look, so its light can move instead of blinking.
    pub id: String,
    pub kind: Kind,
    pub mask: Mask,
    /// Whether this look outlined it. If not, the mask is from a look before, and a light that has
    /// been on the thing since then knows better where it is.
    pub is_outlined: bool,
}
