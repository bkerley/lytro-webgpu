import type { Lattice } from "../grid";
import decodeCode from "./decode.wgsl?raw";
import { checked, uniform } from "./device";

/** Views sit on a grid of offsets from -RADIUS to RADIUS pixels under each lens. */
export const VIEW_RADIUS = 6;
export const VIEWS_ACROSS = 2 * VIEW_RADIUS + 1;

/** Turns the sensor image into a texture array with one layer per viewpoint. */
export async function decodeViews(device: GPUDevice, sensor: GPUTexture, lattice: Lattice): Promise<GPUTexture> {
  // one output row per row of microlenses
  const spacing = (Math.hypot(...lattice.a) * Math.sqrt(3)) / 2;
  const width = Math.floor(sensor.width / spacing);
  const height = Math.floor(sensor.height / spacing);

  return checked(device, () => {
    const views = device.createTexture({
      size: [width, height, VIEWS_ACROSS ** 2],
      format: "rgba16float",
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
    const pipeline = device.createComputePipeline({
      layout: "auto",
      compute: { module: device.createShaderModule({ code: decodeCode }), entryPoint: "main" },
    });
    const linear = device.createSampler({ magFilter: "linear", minFilter: "linear" });
    const sensorView = sensor.createView();
    const storageView = views.createView({ dimension: "2d-array" });
    const temporary: GPUBuffer[] = [];

    // one submission per row of views, so no single one runs for too long
    for (let v = 0; v < VIEWS_ACROSS; v++) {
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      for (let u = 0; u < VIEWS_ACROSS; u++) {
        const data = new ArrayBuffer(48);
        new Float32Array(data, 0, 9).set([
          ...lattice.origin,
          ...lattice.a,
          ...lattice.b,
          u - VIEW_RADIUS,
          v - VIEW_RADIUS,
          spacing,
        ]);
        new Uint32Array(data, 36, 1)[0] = v * VIEWS_ACROSS + u;
        const params = uniform(device, data);
        temporary.push(params);
        pass.setBindGroup(
          0,
          device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [{ buffer: params }, sensorView, linear, storageView].map((resource, binding) => ({
              binding,
              resource,
            })),
          }),
        );
        pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8));
      }
      pass.end();
      device.queue.submit([encoder.finish()]);
    }
    temporary.forEach((b) => b.destroy());
    return views;
  });
}
