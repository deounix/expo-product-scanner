/// With an eighth of the usual light even the brightest things stay below this.
const DARK: u8 = 46;

/// One pixel in this many may be a lamp or its reflection.
const BRIGHTEST: usize = 20;

/// Whether a picture shows too little to recognise anything. Takes the brightness of its pixels.
#[must_use]
pub fn is_dark(pixels: &[u8]) -> bool {
    let lit = pixels.iter().filter(|level| **level >= DARK).count();
    lit * BRIGHTEST < pixels.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_lamp_does_not_light_up_a_dark_picture() {
        let mut pixels = [20; 100];
        pixels[..4].fill(255);
        assert!(is_dark(&pixels));
        pixels[..5].fill(255);
        assert!(!is_dark(&pixels));
        assert!(!is_dark(&[]));
    }
}
