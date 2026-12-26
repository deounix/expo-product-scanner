use std::fmt;

/// A retail barcode whose check digit adds up. UPC-A is stored as EAN-13, so the
/// same product gets the same code on both platforms.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Barcode(String);

impl Barcode {
    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        let code = match text.len() {
            8 | 13 => text.to_owned(),
            12 => format!("0{text}"),
            _ => return None,
        };
        let digits: Vec<u32> = code
            .chars()
            .map(|c| c.to_digit(10))
            .collect::<Option<_>>()?;
        let sum: u32 = digits
            .iter()
            .rev()
            .enumerate()
            .map(|(place, digit)| if place % 2 == 1 { digit * 3 } else { *digit })
            .sum();
        sum.is_multiple_of(10).then_some(Self(code))
    }
}

impl fmt::Display for Barcode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(text: &str) -> Option<String> {
        Barcode::parse(text).map(|b| b.to_string())
    }

    #[test]
    fn accepts_ean_13_and_ean_8() {
        assert_eq!(read("4006381333931").as_deref(), Some("4006381333931"));
        assert_eq!(read("73513537").as_deref(), Some("73513537"));
    }

    #[test]
    fn upc_a_and_its_ean_13_form_are_the_same_code() {
        assert_eq!(read("036000291452"), read("0036000291452"));
        assert!(read("036000291452").is_some());
    }

    #[test]
    fn rejects_misreads() {
        assert_eq!(read("4006381333932"), None);
        assert_eq!(read("40063813339"), None);
        assert_eq!(read("40063813339x1"), None);
        assert_eq!(read(""), None);
    }
}
