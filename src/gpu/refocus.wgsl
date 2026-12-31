// Shift-and-add refocusing (Ng's thesis, chapter 4) over a movable aperture.
struct Params {
  center: vec2f, // aperture position, in view steps from the middle
  radius: f32,   // aperture radius, in view steps
  slope: f32,    // output pixels of shift per view step; picks the focal plane
  gain: f32,
  view_radius: f32,
  // tone controls, each -1 to 1
  contrast: f32,
  highlights: f32,
  shadows: f32,
  whites: f32,
  blacks: f32,
}

@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var views: texture_2d_array<f32>;
@group(0) @binding(2) var linear: sampler;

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

@fragment
fn fragment(in: VertexOut) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(views));
  let r = i32(p.view_radius);
  var sum = vec3f(0.0);
  var total = 0.0;
  for (var v = -r; v <= r; v++) {
    for (var u = -r; u <= r; u++) {
      let view = vec2f(f32(u), f32(v));
      // views in the corners fall outside the lens image
      if (length(view) > p.view_radius + 0.5) { continue; }
      let weight = clamp(p.radius + 0.5 - distance(view, p.center), 0.0, 1.0);
      if (weight == 0.0) { continue; }
      let layer = (v + r) * (2 * r + 1) + (u + r);
      sum += weight * textureSampleLevel(views, linear, in.uv + p.slope * view / size, layer, 0.0).rgb;
      total += weight;
    }
  }
  return vec4f(clamp(tone(perceptual(sum / total * p.gain)), vec3f(0.0), vec3f(1.0)), 1.0);
}
