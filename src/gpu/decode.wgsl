// Resamples the sensor image into one sub-aperture view. Each output pixel
// blends the same offset under its three surrounding microlenses.
struct Params {
  origin: vec2f,
  a: vec2f,
  b: vec2f,
  offset: vec2f, // position under the lens, in sensor pixels
  spacing: f32,  // sensor pixels per output pixel
  layer: u32,
}

@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var rgb: texture_2d<f32>;
@group(0) @binding(2) var linear: sampler;
@group(0) @binding(3) var views: texture_storage_2d_array<rgba16float, write>;

fn under_lens(lens: vec2f) -> vec3f {
  let q = p.origin + lens.x * p.a + lens.y * p.b + p.offset;
  return textureSampleLevel(rgb, linear, (q + 0.5) / vec2f(textureDimensions(rgb)), 0.0).rgb;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(views))) { return; }
  let target_point = (vec2f(id.xy) + 0.5) * p.spacing - p.origin;
  // lattice coordinates of the point
  let det = p.a.x * p.b.y - p.b.x * p.a.y;
  let l = vec2f(
    target_point.x * p.b.y - p.b.x * target_point.y,
    p.a.x * target_point.y - target_point.x * p.a.y,
  ) / det;
  let base = floor(l);
  let f = l - base;
  // each lattice cell is two equilateral triangles
  var color: vec3f;
  if (f.x + f.y < 1.0) {
    color = (1.0 - f.x - f.y) * under_lens(base)
      + f.x * under_lens(base + vec2f(1.0, 0.0))
      + f.y * under_lens(base + vec2f(0.0, 1.0));
  } else {
    color = (f.x + f.y - 1.0) * under_lens(base + vec2f(1.0, 1.0))
      + (1.0 - f.y) * under_lens(base + vec2f(1.0, 0.0))
      + (1.0 - f.x) * under_lens(base + vec2f(0.0, 1.0));
  }
  textureStore(views, id.xy, p.layer, vec4f(color, 1.0));
}
