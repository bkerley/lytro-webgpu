import demosaicCode from "./demosaic.wgsl?raw";
import { checked, uniform } from "./device";
import flatCode from "./flat.wgsl?raw";
import { type RawParams, whiteLevels } from "./params";

/** Unpacks and demosaics a shot into a full-sensor linear sRGB texture. */
export async function develop(
  device: GPUDevice,
  shot: ArrayBuffer,
  lens: ArrayBuffer,
  p: RawParams,
  hot: Uint32Array<ArrayBuffer>,
): Promise<GPUTexture> {
  const expected = (p.width * p.height * 10) / 8;
  if (shot.byteLength !== expected || lens.byteLength !== expected) {
    throw new Error("Raw data is not the size the metadata says");
  }
  const levels = whiteLevels(new Uint8Array(lens), p);

  const flatParams = new ArrayBuffer(48);
  new Uint32Array(flatParams, 0, 2).set([p.width, p.height]);
  new Float32Array(flatParams, 8).set([p.black, p.white, ...p.gains, ...levels]);

  const colorParams = new ArrayBuffer(64);
  new Uint32Array(colorParams, 0, 2).set([p.width, p.height]);
  const rows = new Float32Array(colorParams, 16);
  for (let r = 0; r < 3; r++) rows.set(p.ccm.slice(r * 3, r * 3 + 3), r * 4);

  const temporary: GPUBuffer[] = [];
  const storage = (size: number, data?: ArrayBuffer) => {
    const buffer = device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    if (data) device.queue.writeBuffer(buffer, 0, data);
    temporary.push(buffer);
    return buffer;
  };

  try {
    return await checked(device, () => {
      const inputs = [storage(expected, shot), storage(expected, lens)];
      const flat = storage(p.width * p.height * 4);
      const mask = storage(hot.byteLength, hot.buffer);
      const rgb = device.createTexture({
        size: [p.width, p.height],
        format: "rgba16float",
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
      });

      const encoder = device.createCommandEncoder();
      const run = (code: string, resources: GPUBindingResource[]) => {
        const pipeline = device.createComputePipeline({
          layout: "auto",
          compute: { module: device.createShaderModule({ code }), entryPoint: "main" },
        });
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(
          0,
          device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: resources.map((resource, binding) => ({ binding, resource })),
          }),
        );
        pass.dispatchWorkgroups(Math.ceil(p.width / 8), Math.ceil(p.height / 8));
        pass.end();
      };

      const params = [uniform(device, flatParams), uniform(device, colorParams)];
      temporary.push(...params);
      run(flatCode, [{ buffer: params[0]! }, { buffer: inputs[0]! }, { buffer: inputs[1]! }, { buffer: flat }, { buffer: mask }]);
      run(demosaicCode, [{ buffer: params[1]! }, { buffer: flat }, rgb.createView()]);
      device.queue.submit([encoder.finish()]);
      return rgb;
    });
  } finally {
    // destroy() is safe once the work is submitted
    temporary.forEach((b) => b.destroy());
  }
}
