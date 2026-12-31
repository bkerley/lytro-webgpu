let pending: Promise<GPUDevice> | undefined;

async function create(): Promise<GPUDevice> {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter) throw new Error("This browser has no WebGPU. Try a current Chrome or Safari.");

  // a full-sensor float buffer is bigger than the default 128 MiB binding
  const needed = 7728 * 5368 * 4;
  if (adapter.limits.maxStorageBufferBindingSize < needed) {
    throw new Error("This GPU cannot hold a full Illum frame");
  }
  const device = await adapter.requestDevice({
    requiredLimits: {
      maxStorageBufferBindingSize: needed,
      // the rgba16float frame is twice the size, and the browser may stage it
      maxBufferSize: Math.min(needed * 2, adapter.limits.maxBufferSize),
    },
  });
  void device.lost.then(() => (pending = undefined));
  return device;
}

export function gpuDevice(): Promise<GPUDevice> {
  pending ??= create().catch((error) => {
    pending = undefined;
    throw error;
  });
  return pending;
}

export function uniform(device: GPUDevice, data: ArrayBuffer): GPUBuffer {
  const buffer = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(buffer, 0, data);
  return buffer;
}

/** Throws whatever the GPU rejected while `work` ran, instead of failing silently. */
export async function checked<T>(device: GPUDevice, work: () => T): Promise<T> {
  device.pushErrorScope("out-of-memory");
  device.pushErrorScope("validation");
  const result = work();
  const errors = [await device.popErrorScope(), await device.popErrorScope()];
  const error = errors.find((e) => e !== null);
  if (error) throw new Error(`GPU: ${error.message}`);
  return result;
}
