//! Fits a hexagonal lattice of microlens centers to a white image.
//!
//! The lattice is `center(i, j) = origin + i * a + j * b`, in pixel-index
//! coordinates, with `a` pointing along a lens row and `b` 60 degrees from it.

use wasm_bindgen::prelude::*;

#[derive(Debug, Clone, Copy)]
pub struct Lattice {
    pub origin: [f64; 2],
    pub a: [f64; 2],
    pub b: [f64; 2],
}

impl Lattice {
    pub fn center(&self, i: i32, j: i32) -> [f64; 2] {
        let (i, j) = (f64::from(i), f64::from(j));
        [
            self.origin[0] + i * self.a[0] + j * self.b[0],
            self.origin[1] + i * self.a[1] + j * self.b[1],
        ]
    }
}

pub struct Fit {
    pub lattice: Lattice,
    /// root mean square distance between found and fitted centers, in pixels
    pub rms: f64,
    pub lenses: usize,
}

/// Lytro's 10-bit packing: four high bytes followed by a byte of low bits.
pub fn unpack10(packed: &[u8]) -> Vec<u16> {
    let mut out = Vec::with_capacity(packed.len() / 5 * 4);
    for group in packed.chunks_exact(5) {
        for k in 0..4 {
            out.push((u16::from(group[k]) << 2) | u16::from((group[4] >> (2 * k)) & 3));
        }
    }
    out
}

struct Image<'a> {
    pixels: &'a [u16],
    width: usize,
    height: usize,
}

impl Image<'_> {
    /// Sum of the 2x2 Bayer quad at (x, y), which cancels the color mosaic.
    /// It is centered at (x + 0.5, y + 0.5).
    fn quad(&self, x: usize, y: usize) -> f64 {
        let i = y * self.width + x;
        let p = self.pixels;
        f64::from(p[i]) + f64::from(p[i + 1]) + f64::from(p[i + self.width]) + f64::from(p[i + self.width + 1])
    }

    /// Mean shift from `start` to the brightness centroid of one lens image.
    fn centroid(&self, start: [f64; 2], radius: f64) -> Option<[f64; 2]> {
        let mut c = start;
        for _ in 0..10 {
            let margin = radius + 2.0;
            if c[0] < margin || c[1] < margin || c[0] > self.width as f64 - margin || c[1] > self.height as f64 - margin {
                return None;
            }
            let span = |v: f64| (v - radius - 0.5).floor() as usize..=(v + radius - 0.5).ceil() as usize;
            let inside = |x: usize, y: usize| {
                let (dx, dy) = (x as f64 + 0.5 - c[0], y as f64 + 0.5 - c[1]);
                // a soft edge keeps the result from snapping to whole pixels
                let w = (radius + 0.5 - dx.hypot(dy)).clamp(0.0, 1.0);
                (w > 0.0).then_some((w, dx, dy))
            };
            let mut floor = f64::MAX;
            for y in span(c[1]) {
                for x in span(c[0]) {
                    if inside(x, y).is_some() {
                        floor = floor.min(self.quad(x, y));
                    }
                }
            }
            let (mut sum, mut sx, mut sy) = (0.0, 0.0, 0.0);
            for y in span(c[1]) {
                for x in span(c[0]) {
                    if let Some((w, dx, dy)) = inside(x, y) {
                        let v = w * (self.quad(x, y) - floor);
                        sum += v;
                        sx += v * dx;
                        sy += v * dy;
                    }
                }
            }
            if sum <= 0.0 {
                return None;
            }
            let step = [sx / sum, sy / sum];
            c = [c[0] + step[0], c[1] + step[1]];
            if step[0].hypot(step[1]) < 0.005 {
                break;
            }
        }
        Some(c)
    }
}

fn det3(m: [[f64; 3]; 3]) -> f64 {
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
        + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
}

/// Least squares for `value = k0 + k1 * i + k2 * j`.
fn solve(points: &[(f64, f64, f64)]) -> Option<[f64; 3]> {
    let mut m = [[0.0; 3]; 3];
    let mut rhs = [0.0; 3];
    for &(i, j, value) in points {
        let row = [1.0, i, j];
        for r in 0..3 {
            for c in 0..3 {
                m[r][c] += row[r] * row[c];
            }
            rhs[r] += row[r] * value;
        }
    }
    let d = det3(m);
    if d.abs() < 1e-9 {
        return None;
    }
    Some(std::array::from_fn(|k| {
        let mut n = m;
        for r in 0..3 {
            n[r][k] = rhs[r];
        }
        det3(n) / d
    }))
}

/// `pitch` (pixels) and `rotation` (radians) come from the shot's metadata and
/// only need to be roughly right.
pub fn fit_lattice(pixels: &[u16], width: usize, height: usize, pitch: f64, rotation: f64) -> Option<Fit> {
    if pixels.len() < width * height || !(4.0..=64.0).contains(&pitch) {
        return None;
    }
    let image = Image { pixels, width, height };
    let radius = pitch * 0.4;
    let middle = [width as f64 / 2.0, height as f64 / 2.0];

    // any lens near the middle will do as the origin: start at the brightest spot
    let reach = pitch as usize;
    let mut peak = (0.0, middle);
    for y in middle[1] as usize - reach..middle[1] as usize + reach {
        for x in middle[0] as usize - reach..middle[0] as usize + reach {
            let v = image.quad(x, y);
            if v > peak.0 {
                peak = (v, [x as f64 + 0.5, y as f64 + 0.5]);
            }
        }
    }
    let seed = image.centroid(peak.1, radius)?;

    let third = std::f64::consts::FRAC_PI_3;
    let mut lattice = Lattice {
        origin: seed,
        a: [pitch * rotation.cos(), pitch * rotation.sin()],
        b: [pitch * (rotation + third).cos(), pitch * (rotation + third).sin()],
    };

    // Fit near the seed first, where an error in the guess cannot add up to a
    // whole lens, then widen.
    let corner = middle[0].hypot(middle[1]);
    let mut rms = 0.0;
    let mut lenses = 0;
    for reach in [8.0, 8.0, 24.0, 72.0, 216.0, f64::MAX, f64::MAX] {
        let reach = (reach * pitch).min(corner);
        let span = (2.0 * reach / pitch).ceil() as i32 + 2;
        // a few thousand lenses are plenty
        let step = ((reach / pitch / 40.0) as usize).max(1);
        let mut xs = Vec::new();
        let mut ys = Vec::new();
        let mut squared = 0.0;
        for j in (-span..=span).step_by(step) {
            for i in (-span..=span).step_by(step) {
                let guess = lattice.center(i, j);
                if (guess[0] - seed[0]).hypot(guess[1] - seed[1]) > reach {
                    continue;
                }
                let Some(found) = image.centroid(guess, radius) else { continue };
                let off = (found[0] - guess[0]).hypot(found[1] - guess[1]);
                if off > pitch * 0.25 {
                    continue;
                }
                squared += off * off;
                xs.push((f64::from(i), f64::from(j), found[0]));
                ys.push((f64::from(i), f64::from(j), found[1]));
            }
        }
        if xs.len() < 12 {
            return None;
        }
        let (x, y) = (solve(&xs)?, solve(&ys)?);
        lattice = Lattice { origin: [x[0], y[0]], a: [x[1], y[1]], b: [x[2], y[2]] };
        lenses = xs.len();
        rms = (squared / lenses as f64).sqrt();
    }
    Some(Fit { lattice, rms, lenses })
}

/// Returns `[origin.x, origin.y, a.x, a.y, b.x, b.y, rms, lenses]`.
#[wasm_bindgen]
pub fn fit_white_image(
    packed: &[u8],
    width: usize,
    height: usize,
    pitch: f64,
    rotation: f64,
) -> Result<Vec<f64>, JsError> {
    let pixels = unpack10(packed);
    let fit = fit_lattice(&pixels, width, height, pitch, rotation)
        .ok_or_else(|| JsError::new("Could not find the microlens grid in the white image"))?;
    let Lattice { origin, a, b } = fit.lattice;
    Ok(vec![origin[0], origin[1], a[0], a[1], b[0], b[1], fit.rms, fit.lenses as f64])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn render(truth: &Lattice, width: usize, height: usize) -> Vec<u16> {
        let mut pixels = vec![64u16; width * height];
        for j in -60..60 {
            for i in -60..60 {
                let c = truth.center(i, j);
                for dy in -8..=8 {
                    for dx in -8..=8 {
                        let (x, y) = (c[0].round() as i32 + dx, c[1].round() as i32 + dy);
                        if x < 0 || y < 0 || x >= width as i32 || y >= height as i32 {
                            continue;
                        }
                        let d = (f64::from(x) - c[0]).hypot(f64::from(y) - c[1]);
                        let v = 64.0 + 800.0 * (7.0 - d).clamp(0.0, 1.0);
                        let at = y as usize * width + x as usize;
                        pixels[at] = pixels[at].max(v as u16);
                    }
                }
            }
        }
        pixels
    }

    #[test]
    fn recovers_a_known_lattice_from_a_rough_guess() {
        let (pitch, angle) = (14.29_f64, -0.002_f64);
        let third = std::f64::consts::FRAC_PI_3;
        let truth = Lattice {
            origin: [203.3, 151.8],
            a: [pitch * angle.cos(), pitch * angle.sin()],
            b: [pitch * (angle + third).cos(), pitch * (angle + third).sin()],
        };
        let fit = fit_lattice(&render(&truth, 400, 300), 400, 300, 14.2, 0.0).unwrap();

        assert!(fit.rms < 0.3, "rms {}", fit.rms);
        assert!((fit.lattice.a[0] - truth.a[0]).abs() < 0.01);
        assert!((fit.lattice.b[1] - truth.b[1]).abs() < 0.01);
        // the fitted origin is some lens of the true lattice
        let [x, y] = fit.lattice.origin;
        let nearest = (-30..30)
            .flat_map(|j| (-30..30).map(move |i| (i, j)))
            .map(|(i, j)| {
                let c = truth.center(i, j);
                (c[0] - x).hypot(c[1] - y)
            })
            .fold(f64::MAX, f64::min);
        assert!(nearest < 0.1, "origin off by {nearest}");
    }

    #[test]
    fn unpacks_ten_bits() {
        assert_eq!(unpack10(&[0xff, 0x00, 0x80, 0x01, 0b11_10_01_00]), [1020, 1, 514, 7]);
    }
}
