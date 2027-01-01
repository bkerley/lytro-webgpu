import { refineStep } from "../depth";
import depthCode from "./depth.wgsl?raw";
import { uniform } from "./device";

export interface DepthMap {
  width: number;
  height: number;
  /** the slope that focuses each pixel, row by row */
  slope: Float32Array;
  /** 0 to 1: how clearly that slope beat the others */
  confidence: Float32Array;
  /** perceptual brightness from the middle view */
  guide: Float32Array;
  /** the ends of the search */
  min: number;
  max: number;
}

/**
 * Measures every pixel in many small submissions, waiting for each, so that
 * redraws slot in between them. Resolves to nothing if `cancelled` turns true.
 */
export async function measureDepth(
  device: GPUDevice,
  views: GPUTexture,
  viewRadius: number,
  { min, max, step }: { min: number; max: number; step: number },
  progress: (fraction: number) => void,
  cancelled: () => boolean,
): Promise<DepthMap | undefined> {
  if (cancelled()) return;
  const { width, height } = views;
  const pixels = width * height;
  const steps = Math.round((max - min) / step) + 1;

  const stage = GPUShaderStage.COMPUTE;
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: stage, buffer: { type: "uniform" } },
      { binding: 1, visibility: stage, texture: { viewDimension: "2d-array" } },
      { binding: 2, visibility: stage, sampler: {} },
      ...[3, 4, 5, 6, 7].map((binding) => ({ binding, visibility: stage, buffer: { type: "storage" as const } })),
    ],
  });
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
  const module = device.createShaderModule({ code: depthCode });
  const pipelines = ["disagree", "smooth_across", "smooth_down_and_keep"].map((entryPoint) =>
    device.createComputePipeline({ layout: pipelineLayout, compute: { module, entryPoint } }),
  );

  const storage = (bytes: number) =>
    device.createBuffer({ size: bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
  const params = uniform(device, new ArrayBuffer(32));
  const raw = storage(pixels * 4);
  const across = storage(pixels * 4);
  const best = storage(pixels * 16);
  const seen = storage(pixels * 8);
  const guide = storage(pixels * 4);
  const readable = device.createBuffer({ size: pixels * 28, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  const buffers = [params, raw, across, best, seen, guide, readable];

  try {
    const linear = device.createSampler({ magFilter: "linear", minFilter: "linear" });
    const group = device.createBindGroup({
      layout,
      entries: [
        { buffer: params },
        views.createView({ dimension: "2d-array" }),
        linear,
        ...[raw, across, best, seen, guide].map((buffer) => ({ buffer })),
      ].map((resource, binding) => ({ binding, resource })),
    });

    for (let index = 0; index < steps; index++) {
      const data = new ArrayBuffer(32);
      new Uint32Array(data, 0, 2).set([width, height]);
      new Float32Array(data, 8, 1)[0] = min + index * step;
      new Uint32Array(data, 12, 1)[0] = index;
      new Float32Array(data, 16, 1)[0] = viewRadius;
      device.queue.writeBuffer(params, 0, data);
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setBindGroup(0, group);
      for (const pipeline of pipelines) {
        pass.setPipeline(pipeline);
        pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8));
      }
      pass.end();
      device.queue.submit([encoder.finish()]);
      await device.queue.onSubmittedWorkDone();
      await new Promise((resolve) => setTimeout(resolve)); // let input and drawing in
      if (cancelled()) return;
      progress((index + 1) / steps);
    }

    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(best, 0, readable, 0, pixels * 16);
    encoder.copyBufferToBuffer(seen, 0, readable, pixels * 16, pixels * 8);
    encoder.copyBufferToBuffer(guide, 0, readable, pixels * 24, pixels * 4);
    device.queue.submit([encoder.finish()]);
    await readable.mapAsync(GPUMapMode.READ);
    if (cancelled()) return;
    const result = new Float32Array(readable.getMappedRange());

    const slope = new Float32Array(pixels);
    const confidence = new Float32Array(pixels);
    for (let i = 0; i < pixels; i++) {
      const [cost, at, before, after] = [result[4 * i]!, result[4 * i + 1]!, result[4 * i + 2]!, result[4 * i + 3]!];
      const mean = result[4 * pixels + 2 * i + 1]! / steps;
      slope[i] = min + (at + refineStep(before, cost, after)) * step;
      confidence[i] = trust(cost, mean);
    }
    return { width, height, slope, confidence, guide: result.slice(6 * pixels), min, max };
  } finally {
    buffers.forEach((b) => b.destroy());
  }
}

/** A dip counts when it is deep both for this pixel and against sensor noise. */
function trust(cost: number, mean: number): number {
  const dip = mean - cost;
  if (dip <= 0) return 0;
  return (dip / mean) ** 2 * Math.min(1, dip / 0.001);
}
