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
  tilt: vec2f,  // change in slope per output pixel
  pivot: vec2f, // output pixel where the slope is `slope`
}

@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var views: texture_2d_array<f32>;
@group(0) @binding(2) var linear: sampler;

@fragment
fn fragment(in: VertexOut) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(views));
  let r = i32(p.view_radius);
  var sum = vec3f(0.0);
  var total = 0.0;
  let slope = p.slope + dot(p.tilt, in.uv * size - p.pivot);
  for (var v = -r; v <= r; v++) {
    for (var u = -r; u <= r; u++) {
      let view = vec2f(f32(u), f32(v));
      // views in the corners fall outside the lens image
      if (length(view) > p.view_radius + 0.5) { continue; }
      let weight = clamp(p.radius + 0.5 - distance(view, p.center), 0.0, 1.0);
      if (weight == 0.0) { continue; }
      let layer = (v + r) * (2 * r + 1) + (u + r);
      sum += weight * textureSampleLevel(views, linear, in.uv + slope * view / size, layer, 0.0).rgb;
      total += weight;
    }
  }
  return vec4f(clamp(tone(perceptual(sum / total * p.gain)), vec3f(0.0), vec3f(1.0)), 1.0);
}
