// Pass 1: unpack, repair hot pixels, black level, flat-field against the white
// image, white balance.
struct Params {
  size: vec2u,
  black: f32,
  white: f32,
  gains: vec4f,
  levels: vec4f,
}

@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> shot: array<u32>;
@group(0) @binding(2) var<storage, read> lens: array<u32>;
@group(0) @binding(3) var<storage, read_write> flat_out: array<f32>;
@group(0) @binding(4) var<storage, read> hot: array<u32>;

fn byte_of(word: u32, i: u32) -> u32 {
  return (word >> ((i % 4u) * 8u)) & 0xffu;
}

fn shot_at(i: u32) -> f32 {
  let group = (i / 4u) * 5u;
  let k = i % 4u;
  let hi = byte_of(shot[(group + k) / 4u], group + k);
  let lo = byte_of(shot[(group + 4u) / 4u], group + 4u);
  return f32((hi << 2u) | ((lo >> (2u * k)) & 3u));
}

fn lens_at(i: u32) -> f32 {
  let group = (i / 4u) * 5u;
  let k = i % 4u;
  let hi = byte_of(lens[(group + k) / 4u], group + k);
  let lo = byte_of(lens[(group + 4u) / 4u], group + 4u);
  return f32((hi << 2u) | ((lo >> (2u * k)) & 3u));
}

fn is_hot(i: u32) -> bool {
  return ((hot[i / 32u] >> (i % 32u)) & 1u) != 0u;
}

// A listed pixel takes the median of the nearest good pixels of its own colour,
// two away in each direction. The white image has the same defects as the shot.
fn repaired(at: vec2i, from_shot: bool) -> f32 {
  let size = vec2i(p.size);
  let i = u32(at.y * size.x + at.x);
  var own: f32;
  if (from_shot) { own = shot_at(i); } else { own = lens_at(i); }
  if (!is_hot(i)) { return own; }

  var good: array<f32, 4>;
  var n = 0;
  let steps = array<vec2i, 4>(vec2i(-2, 0), vec2i(2, 0), vec2i(0, -2), vec2i(0, 2));
  for (var k = 0; k < 4; k++) {
    let q = at + steps[k];
    if (any(q < vec2i(0)) || any(q >= size)) { continue; }
    let j = u32(q.y * size.x + q.x);
    if (is_hot(j)) { continue; }
    var v: f32;
    if (from_shot) { v = shot_at(j); } else { v = lens_at(j); }
    // insertion sort
    var m = n;
    while (m > 0 && good[m - 1] > v) {
      good[m] = good[m - 1];
      m--;
    }
    good[m] = v;
    n++;
  }
  if (n == 0) { return own; }
  return 0.5 * (good[(n - 1) / 2] + good[n / 2]);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= p.size.x || id.y >= p.size.y) { return; }
  let i = id.y * p.size.x + id.x;
  let site = (id.y % 2u) * 2u + (id.x % 2u);
  let value = max(repaired(vec2i(id.xy), true) - p.black, 0.0) / (p.white - p.black);
  // the floor stops the dark gaps between microlenses from exploding into noise
  let shade = max((repaired(vec2i(id.xy), false) - p.black) / p.levels[site], 0.15);
  flat_out[i] = min(value / shade * p.gains[site], 1.0);
}
