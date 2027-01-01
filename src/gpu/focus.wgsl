// How badly the views disagree about one patch, for each candidate slope. The
// slope where they agree best is the one that brings the patch into focus.
struct Params {
  point: vec2f,  // patch middle, in output pixels, as seen through view (0, 0)
  center: vec2f, // viewpoint the picture is being shown from
  lowest: f32,   // first slope tried
  step: f32,
  view_radius: f32,
}

@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var views: texture_2d_array<f32>;
@group(0) @binding(2) var linear: sampler;
@group(0) @binding(3) var<storage, read_write> cost: array<f32>;

const PATCH = 8; // pixels either side of the middle
const NEAR = 4.5; // outer views are dimmed by vignetting, so leave them out

@compute @workgroup_size(16)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&cost)) { return; }
  let slope = p.lowest + f32(id.x) * p.step;
  let size = vec2f(textureDimensions(views));
  let r = i32(p.view_radius);
  var total = 0.0;
  for (var y = -PATCH; y <= PATCH; y++) {
    for (var x = -PATCH; x <= PATCH; x++) {
      let pixel = p.point + vec2f(f32(x), f32(y));
      var sum = vec3f(0.0);
      var squares = vec3f(0.0);
      var count = 0.0;
      for (var v = -r; v <= r; v++) {
        for (var u = -r; u <= r; u++) {
          let view = vec2f(f32(u), f32(v));
          if (length(view) > NEAR) { continue; }
          let layer = (v + r) * (2 * r + 1) + (u + r);
          let uv = (pixel + slope * (view - p.center)) / size;
          // square root, so shadows count about as much as they look
          let c = sqrt(max(textureSampleLevel(views, linear, uv, layer, 0.0).rgb, vec3f(0.0)));
          sum += c;
          squares += c * c;
          count += 1.0;
        }
      }
      let mean = sum / count;
      total += dot(squares / count - mean * mean, vec3f(1.0));
    }
  }
  cost[id.x] = total;
}
