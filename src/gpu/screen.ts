import common from "./common.wgsl?raw";
import { uniform } from "./device";

/** A canvas plus one full-screen fragment shader with a uniform and a texture. */
export function screen(device: GPUDevice, canvas: HTMLCanvasElement, code: string, uniformBytes: number) {
  const context = canvas.getContext("webgpu")!;
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format });
  const module = device.createShaderModule({ code: common + code });
  const pipeline = device.createRenderPipeline({
    layout: "auto",
    vertex: { module, entryPoint: "vertex" },
    fragment: { module, entryPoint: "fragment", targets: [{ format }] },
  });
  const params = uniform(device, new ArrayBuffer(uniformBytes));

  return (data: Float32Array<ArrayBuffer>, ...resources: GPUBindingResource[]) => {
    device.queue.writeBuffer(params, 0, data);
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: "clear", storeOp: "store" }],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(
      0,
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [{ buffer: params }, ...resources].map((resource, binding) => ({ binding, resource })),
      }),
    );
    pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
  };
}
