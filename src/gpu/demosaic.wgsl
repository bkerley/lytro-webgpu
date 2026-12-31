// Pass 2: Malvar-He-Cutler demosaic of a GR/BG mosaic, then the color matrix.
struct Params {
  size: vec2u,
  row0: vec4f,
  row1: vec4f,
  row2: vec4f,
}

@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> flat_in: array<f32>;
@group(0) @binding(2) var rgb_out: texture_storage_2d<rgba16float, write>;

fn at(q: vec2i) -> f32 {
  // mirror at the edges, which keeps the Bayer phase
  let size = vec2i(p.size);
  var c = abs(q);
  c = min(c, 2 * size - 2 - c);
  return flat_in[c.y * size.x + c.x];
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= p.size.x || id.y >= p.size.y) { return; }
  let q = vec2i(id.xy);
  let c = at(q);
  let h1 = at(q + vec2i(-1, 0)) + at(q + vec2i(1, 0));
  let v1 = at(q + vec2i(0, -1)) + at(q + vec2i(0, 1));
  let h2 = at(q + vec2i(-2, 0)) + at(q + vec2i(2, 0));
  let v2 = at(q + vec2i(0, -2)) + at(q + vec2i(0, 2));
  let d = at(q + vec2i(-1, -1)) + at(q + vec2i(1, -1)) + at(q + vec2i(-1, 1)) + at(q + vec2i(1, 1));

  let green_here = (4.0 * c + 2.0 * (h1 + v1) - (h2 + v2)) / 8.0;
  let across = (5.0 * c + 4.0 * h1 - d - h2 + 0.5 * v2) / 8.0; // color in this row
  let down = (5.0 * c + 4.0 * v1 - d - v2 + 0.5 * h2) / 8.0; // color in this column
  let diagonal = (6.0 * c + 2.0 * d - 1.5 * (h2 + v2)) / 8.0;

  var rgb: vec3f;
  let odd = q % vec2i(2);
  if (odd.x == 0 && odd.y == 0) { rgb = vec3f(across, c, down); } // green on a red row
  else if (odd.x == 1 && odd.y == 0) { rgb = vec3f(c, green_here, diagonal); } // red
  else if (odd.x == 0 && odd.y == 1) { rgb = vec3f(diagonal, green_here, c); } // blue
  else { rgb = vec3f(down, c, across); } // green on a blue row

  rgb = clamp(rgb, vec3f(0.0), vec3f(1.0));
  let linear = vec3f(dot(p.row0.xyz, rgb), dot(p.row1.xyz, rgb), dot(p.row2.xyz, rgb));
  textureStore(rgb_out, q, vec4f(max(linear, vec3f(0.0)), 1.0));
}
