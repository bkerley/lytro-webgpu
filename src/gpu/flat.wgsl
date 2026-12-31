// Pass 1: unpack, black level, flat-field against the white image, white balance.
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

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= p.size.x || id.y >= p.size.y) { return; }
  let i = id.y * p.size.x + id.x;
  let site = (id.y % 2u) * 2u + (id.x % 2u);
  let value = max(shot_at(i) - p.black, 0.0) / (p.white - p.black);
  // the floor stops the dark gaps between microlenses from exploding into noise
  let shade = max((lens_at(i) - p.black) / p.levels[site], 0.15);
  flat_out[i] = min(value / shade * p.gains[site], 1.0);
}
