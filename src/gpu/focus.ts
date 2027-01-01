import { under } from "../tilt";
import { uniform } from "./device";
import focusCode from "./focus.wgsl?raw";

/**
 * Finds the slope that focuses a spot, by trying every step from `lowest` to
 * `highest`. The spot is `point` in output pixels, as shown from viewpoint
 * `center` while focused at `slope`.
 */
export function focusFinder(
  device: GPUDevice,
  views: GPUTexture,
  viewRadius: number,
  { min: lowest, max: highest, step }: { min: number; max: number; step: number },
) {
  const pipeline = device.createComputePipeline({
    layout: "auto",
    compute: { module: device.createShaderModule({ code: focusCode }), entryPoint: "main" },
  });
  const linear = device.createSampler({ magFilter: "linear", minFilter: "linear" });
  const array = views.createView({ dimension: "2d-array" });
  const count = Math.round((highest - lowest) / step) + 1;

  /** the best slope for the patch of the scene around `middle` in the middle view */
  const search = async (middle: [number, number]): Promise<number> => {
    const params = uniform(device, new Float32Array([...middle, lowest, step, viewRadius, 0]).buffer);
    const size = count * 4;
    const cost = device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const readable = device.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    try {
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(
        0,
        device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [{ buffer: params }, array, linear, { buffer: cost }].map((resource, binding) => ({
            binding,
            resource,
          })),
        }),
      );
      pass.dispatchWorkgroups(Math.ceil(count / 16));
      pass.end();
      encoder.copyBufferToBuffer(cost, 0, readable, 0, size);
      device.queue.submit([encoder.finish()]);
      await readable.mapAsync(GPUMapMode.READ);
      const costs = new Float32Array(readable.getMappedRange());
      return lowest + costs.indexOf(Math.min(...costs)) * step;
    } finally {
      [params, cost, readable].forEach((b) => b.destroy());
    }
  };

  /*
   * Seen from off center, which part of the scene is under the pointer depends
   * on how far away it is. So guess, search there, and look again from what was
   * found, until the patch stops moving.
   */
  return async (point: [number, number], center: [number, number], slope: number): Promise<number> => {
    let found = slope;
    let moved = Infinity;
    for (let round = 0; round < 5 && moved >= 1; round++) {
      const next = await search(under(point, center, slope, found));
      moved = Math.abs(next - found) * Math.hypot(...center);
      // the first guess was only the focus on screen, so it always gets checked
      if (round === 0 && center.some((c) => c !== 0)) moved = Infinity;
      found = next;
    }
    return found;
  };
}
