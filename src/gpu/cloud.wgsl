// The depth map as a cloud of coloured squares, and the focal plane through it.
// A pixel's inverse distance is taken to be linear in its slope, so seen from
// the camera the cloud is the photo, and a tilted focus stays a flat plane.
struct Params {
  size: vec2f,  // of the light field, in pixels
  tilt: vec2f,
  pivot: vec2f,
  focus: f32,
  half_width: f32, // slope either side of the plane that looks sharp
  strength: f32,   // how much distance one unit of slope makes
  yaw: f32,
  pitch: f32,
  middle: f32,     // distance the cloud turns about
  gain: f32,
  contrast: f32,
  highlights: f32,
  shadows: f32,
  whites: f32,
  blacks: f32,
  layer: f32,      // the middle view
}

@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var views: texture_2d_array<f32>;
@group(0) @binding(2) var<storage, read> depth: array<f32>;

const HALF_FIELD = 0.364; // tangent of half the angle across the picture
const NEAREST = 0.05;
const FARTHEST = 40.0;

fn distance_of(slope: f32) -> f32 {
  return 1.0 / max(1.0 - p.strength * slope, 0.1);
}

fn plane_at(pixel: vec2f) -> f32 {
  return p.focus + dot(p.tilt, pixel - p.pivot);
}

/** where a pixel at a given slope lands on screen, before dividing by w */
fn project(pixel: vec2f, slope: f32) -> vec4f {
  let field = vec2f(HALF_FIELD, HALF_FIELD * p.size.y / p.size.x);
  let z = distance_of(slope);
  var q = vec3f((pixel / p.size * 2.0 - 1.0) * vec2f(1.0, -1.0) * field * z, z - p.middle);
  q = vec3f(q.x * cos(p.yaw) - q.z * sin(p.yaw), q.y, q.x * sin(p.yaw) + q.z * cos(p.yaw));
  q = vec3f(q.x, q.y * cos(p.pitch) + q.z * sin(p.pitch), q.z * cos(p.pitch) - q.y * sin(p.pitch));
  let w = q.z + p.middle;
  return vec4f(q.xy / field, (w - NEAREST) * FARTHEST / (FARTHEST - NEAREST), w);
}

struct Point {
  @builtin(position) position: vec4f,
  @location(0) color: vec3f,
}

const SQUARE = array(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1));

@vertex
fn point_vertex(@builtin(vertex_index) corner: u32, @builtin(instance_index) i: u32) -> Point {
  let width = u32(p.size.x);
  let at = vec2u(i % width, i / width);
  let pixel = vec2f(at) + 0.5;
  let slope = depth[i];
  var position = project(pixel, slope);
  // a bit over a pixel across, so turning the cloud doesn't open gaps at once
  position += vec4f(SQUARE[corner] * 1.6 / p.size * distance_of(slope), 0.0, 0.0);
  let linear = textureLoad(views, at, i32(p.layer), 0).rgb;
  var color = clamp(tone(perceptual(linear * p.gain)), vec3f(0.0), vec3f(1.0));
  if (abs(slope - plane_at(pixel)) <= p.half_width) {
    color = mix(color, vec3f(1.0, 0.84, 0.04), 0.3);
  }
  return Point(position, color);
}

@fragment
fn point_fragment(in: Point) -> @location(0) vec4f {
  return vec4f(in.color, 1.0);
}

/** corner 0 to 3 of the picture, at `offset` slopes from the focal plane */
fn corner_of(corner: u32, offset: f32) -> vec4f {
  let pixel = vec2f(f32(corner & 1u), f32(corner >> 1u)) * p.size;
  return project(pixel, plane_at(pixel) + offset);
}

// the sharp region's near and far faces, faint, so they only show once turned
@vertex
fn face_vertex(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  var corners = array(0u, 1u, 2u, 2u, 1u, 3u);
  return corner_of(corners[i % 6u], select(-p.half_width, p.half_width, i >= 6u));
}

@fragment
fn face_fragment() -> @location(0) vec4f {
  let turned = clamp(length(vec2f(p.yaw, p.pitch)) * 2.0, 0.0, 1.0);
  return vec4f(1.0, 0.84, 0.04, 0.1 * turned);
}

// its twelve edges
@vertex
fn edge_vertex(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  var ring = array(0u, 1u, 1u, 3u, 3u, 2u, 2u, 0u);
  if (i < 16u) {
    return corner_of(ring[i % 8u], select(-p.half_width, p.half_width, i >= 8u));
  }
  let k = i - 16u;
  return corner_of(k / 2u, select(-p.half_width, p.half_width, k % 2u == 1u));
}

@fragment
fn edge_fragment() -> @location(0) vec4f {
  return vec4f(1.0, 0.84, 0.04, 0.9);
}
