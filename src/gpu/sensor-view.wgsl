// Shows a window of the demosaiced sensor image.
struct View {
  origin: vec2f, // window in sensor pixels
  extent: vec2f,
  gain: f32,
}

@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var rgb: texture_2d<f32>;

@fragment
fn fragment(in: VertexOut) -> @location(0) vec4f {
  // box filter over the sensor pixels that fall in this screen pixel
  let step = fwidth(in.uv) * view.extent;
  let n = vec2i(clamp(ceil(step), vec2f(1.0), vec2f(8.0)));
  var sum = vec3f(0.0);
  for (var y = 0; y < n.y; y++) {
    for (var x = 0; x < n.x; x++) {
      let offset = ((vec2f(f32(x), f32(y)) + 0.5) / vec2f(n) - 0.5) * step;
      let q = vec2i(floor(view.origin + in.uv * view.extent + offset));
      sum += textureLoad(rgb, clamp(q, vec2i(0), vec2i(textureDimensions(rgb)) - 1), 0).rgb;
    }
  }
  return vec4f(encode_srgb(sum / f32(n.x * n.y) * view.gain), 1.0);
}
