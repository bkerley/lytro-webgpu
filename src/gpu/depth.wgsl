// A depth map, one candidate slope per submission: how much the views disagree
// at every pixel, smoothed over a patch, keeping the best slope seen so far.
struct Params {
  size: vec2u,
  slope: f32,
  index: u32, // which step of the search this is
  view_radius: f32,
}

@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var views: texture_2d_array<f32>;
@group(0) @binding(2) var linear: sampler;
@group(0) @binding(3) var<storage, read_write> raw: array<f32>;
@group(0) @binding(4) var<storage, read_write> across: array<f32>;
// lowest cost, its step, and the costs one step before and after it
@group(0) @binding(5) var<storage, read_write> best: array<vec4f>;
// the last step's cost, and the sum over all steps
@group(0) @binding(6) var<storage, read_write> seen: array<vec2f>;
// brightness seen from the middle, whose edges the depth should follow
@group(0) @binding(7) var<storage, read_write> guide: array<f32>;

const PATCH = 5; // pixels either side
const NEAR = 4.5; // outer views are dimmed by vignetting, so leave them out

@compute @workgroup_size(8, 8)
fn disagree(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= p.size)) { return; }
  let size = vec2f(textureDimensions(views));
  let r = i32(p.view_radius);
  var sum = vec3f(0.0);
  var squares = vec3f(0.0);
  var count = 0.0;
  for (var v = -r; v <= r; v++) {
    for (var u = -r; u <= r; u++) {
      let view = vec2f(f32(u), f32(v));
      if (length(view) > NEAR) { continue; }
      let layer = (v + r) * (2 * r + 1) + (u + r);
      let uv = (vec2f(id.xy) + 0.5 + p.slope * view) / size;
      // square root, so shadows count about as much as they look
      let c = sqrt(max(textureSampleLevel(views, linear, uv, layer, 0.0).rgb, vec3f(0.0)));
      sum += c;
      if (u == 0 && v == 0) {
        guide[id.y * p.size.x + id.x] = dot(c, vec3f(0.2126, 0.7152, 0.0722));
      }
      squares += c * c;
      count += 1.0;
    }
  }
  let mean = sum / count;
  raw[id.y * p.size.x + id.x] = dot(squares / count - mean * mean, vec3f(1.0));
}

@compute @workgroup_size(8, 8)
fn smooth_across(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= p.size)) { return; }
  var total = 0.0;
  for (var k = -PATCH; k <= PATCH; k++) {
    let x = u32(clamp(i32(id.x) + k, 0, i32(p.size.x) - 1));
    total += raw[id.y * p.size.x + x];
  }
  across[id.y * p.size.x + id.x] = total / f32(2 * PATCH + 1);
}

@compute @workgroup_size(8, 8)
fn smooth_down_and_keep(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= p.size)) { return; }
  var total = 0.0;
  for (var k = -PATCH; k <= PATCH; k++) {
    let y = u32(clamp(i32(id.y) + k, 0, i32(p.size.y) - 1));
    total += across[y * p.size.x + id.x];
  }
  let cost = total / f32(2 * PATCH + 1);

  let i = id.y * p.size.x + id.x;
  let step = f32(p.index);
  var b = best[i];
  var s = seen[i];
  if (p.index == 0u) {
    b = vec4f(cost, 0.0, -1.0, -1.0);
    s = vec2f(0.0);
  } else if (cost < b.x) {
    b = vec4f(cost, step, s.x, -1.0);
  } else if (step == b.y + 1.0) {
    b.w = cost;
  }
  best[i] = b;
  seen[i] = vec2f(cost, s.y + cost);
}
