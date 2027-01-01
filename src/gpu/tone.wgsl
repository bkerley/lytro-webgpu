// Tone controls. Needs a uniform `p` with contrast, highlights, shadows, whites
// and blacks, each -1 to 1.

// sRGB curve without the clip, so highlights above 1 can still be pulled back
fn perceptual(linear: vec3f) -> vec3f {
  let c = max(linear, vec3f(0.0));
  return select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308));
}

// Works on luminance and shifts all channels together, which keeps hues put.
fn tone(color: vec3f) -> vec3f {
  let before = dot(color, vec3f(0.2126, 0.7152, 0.0722));
  var y = before;
  if (p.highlights < 0.0 && y > 0.7) {
    y = mix(y, 0.7 + 0.3 * (1.0 - exp(-(y - 0.7) / 0.3)), -p.highlights);
  }
  let t = clamp(y, 0.0, 1.0);
  let u = 1.0 - t;
  y += 0.12 * p.highlights * 6.75 * t * t * u   // bump around 2/3
    + 0.10 * p.shadows * 6.75 * t * u * u       // bump around 1/3
    + 0.15 * p.whites * t * t * t * t           // the top end
    + 0.08 * p.blacks * u * u * u * u;          // the bottom end
  let c = clamp(y, 0.0, 1.0);
  y += 0.8 * p.contrast * (c * c * (3.0 - 2.0 * c) - c);
  return color + (y - before);
}
