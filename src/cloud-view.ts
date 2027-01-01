// The depth map in three dimensions: drag to turn it, with the focal plane shown.
import cloudCode from "./gpu/cloud.wgsl?raw";
import { uniform } from "./gpu/device";
import toneCode from "./gpu/tone.wgsl?raw";
import type { Tilt } from "./tilt";
import { el, slider } from "./ui";

export interface CloudState {
  focus: number;
  halfWidth: number;
  tilt: Tilt;
  /** exposure gain, then contrast, highlights, shadows, whites and blacks */
  tone: number[];
}

export function cloudView(device: GPUDevice, views: GPUTexture, viewRadius: number) {
  const { width, height } = views;
  const canvas = el("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.title = "Drag to turn";
  canvas.setAttribute("role", "img");
  canvas.ariaLabel = "3D point cloud of the photo";

  const context = canvas.getContext("webgpu")!;
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format });
  const module = device.createShaderModule({ code: toneCode + cloudCode });
  const pipeline = (name: string, topology: GPUPrimitiveTopology, solid: boolean) =>
    device.createRenderPipeline({
      layout: "auto",
      vertex: { module, entryPoint: `${name}_vertex` },
      primitive: { topology },
      fragment: {
        module,
        entryPoint: `${name}_fragment`,
        targets: [
          {
            format,
            ...(!solid && {
              blend: {
                color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" },
                alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
              },
            }),
          },
        ],
      },
      depthStencil: { format: "depth24plus", depthWriteEnabled: solid, depthCompare: "less" },
    });
  const points = pipeline("point", "triangle-list", true);
  const faces = pipeline("face", "triangle-list", false);
  const edges = pipeline("edge", "line-list", false);

  const params = uniform(device, new ArrayBuffer(80));
  const depths = device.createBuffer({
    size: width * height * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  const depthTarget = () =>
    device.createTexture({
      size: [canvas.width, canvas.height],
      format: "depth24plus",
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
  let zBuffer = depthTarget();
  const bind = (target: GPURenderPipeline, resources: GPUBindingResource[]) =>
    device.createBindGroup({
      layout: target.getBindGroupLayout(0),
      entries: resources.map((resource, binding) => ({ binding, resource })),
    });
  const groups = [
    bind(points, [{ buffer: params }, views.createView({ dimension: "2d-array" }), { buffer: depths }]),
    bind(faces, [{ buffer: params }]),
    bind(edges, [{ buffer: params }]),
  ] as const;

  let state: CloudState | undefined;
  let middleSlope: number | undefined; // set once there is a depth map
  let yaw = 0;
  let pitch = 0;
  let pending = 0;
  let destroyed = false;

  const paint = () => {
    // hidden or not yet measured: nothing to show
    if (destroyed || !state || middleSlope === undefined || !canvas.clientWidth) return;
    const strength = exaggeration.value();
    // as sharp as it is shown, up to twice the light field
    const scale = Math.min(2, Math.max(1, (canvas.clientWidth * devicePixelRatio) / width));
    if (canvas.width !== Math.round(width * scale)) {
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      zBuffer.destroy();
      zBuffer = depthTarget();
    }
    device.queue.writeBuffer(
      params,
      0,
      new Float32Array([
        width,
        height,
        ...state.tilt.gradient,
        ...state.tilt.pivot,
        state.focus,
        state.halfWidth,
        strength,
        yaw,
        pitch,
        1 / Math.max(1 - strength * middleSlope, 0.1),
        ...state.tone,
        (views.depthOrArrayLayers - 1) / 2,
        0,
      ]),
    );
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: context.getCurrentTexture().createView(),
          clearValue: [0.067, 0.067, 0.067, 1],
          loadOp: "clear",
          storeOp: "store",
        },
      ],
      depthStencilAttachment: {
        view: zBuffer.createView(),
        depthClearValue: 1,
        depthLoadOp: "clear",
        depthStoreOp: "discard",
      },
    });
    [
      [points, 6, width * height],
      [faces, 12, 1],
      [edges, 24, 1],
    ].forEach(([target, vertices, instances], i) => {
      pass.setPipeline(target as GPURenderPipeline);
      pass.setBindGroup(0, groups[i]!);
      pass.draw(vertices as number, instances as number);
    });
    pass.end();
    device.queue.submit([encoder.finish()]);
  };
  const draw = () => {
    pending ||= requestAnimationFrame(() => {
      pending = 0;
      paint();
    });
  };
  // draws when first shown, and when the sidebar changes size
  const appeared = new ResizeObserver(draw);
  appeared.observe(canvas);

  canvas.addEventListener("pointerdown", (e) => canvas.setPointerCapture(e.pointerId));
  canvas.addEventListener("pointermove", (e) => {
    if (!canvas.hasPointerCapture(e.pointerId)) return;
    const turn = (angle: number, pixels: number) =>
      Math.min(1, Math.max(-1, angle + (3 * pixels) / canvas.clientWidth));
    yaw = turn(yaw, e.movementX);
    pitch = turn(pitch, e.movementY);
    draw();
  });

  const reset = el("button", "⟲");
  reset.title = reset.ariaLabel = "Back to the camera's view";
  reset.addEventListener("click", () => {
    yaw = pitch = 0;
    draw();
  });
  const exaggeration = slider("Depth exaggeration", {
    min: 0,
    max: 0.45,
    step: 0.01,
    value: 0.25,
    format: (v) => `${Math.round((v / 0.25) * 100)}%`,
    change: draw,
  });
  exaggeration.node.classList.add("upright");
  exaggeration.node.title = "Depth exaggeration (double-click to reset)";
  const status = el("p", "Depth map waiting…");
  status.className = "status";
  const stage = el("div");
  stage.append(canvas, reset, status);
  const node = el("div");
  node.className = "cloud";
  reset.hidden = canvas.hidden = exaggeration.node.hidden = true;
  node.append(stage, exaggeration.node);

  return {
    node,
    draw,
    note: (text: string) => {
      status.textContent = text;
    },
    show: (slope: Float32Array<ArrayBufferLike>) => {
      device.queue.writeBuffer(depths, 0, slope as Float32Array<ArrayBuffer>);
      middleSlope = Float32Array.from(slope).sort()[slope.length >> 1]!;
      reset.hidden = canvas.hidden = exaggeration.node.hidden = false;
      draw();
    },
    update: (next: CloudState) => {
      state = next;
      draw();
    },
    destroy: () => {
      destroyed = true;
      appeared.disconnect();
      cancelAnimationFrame(pending);
      [params, depths, zBuffer].forEach((r) => r.destroy());
    },
  };
}

export type CloudView = ReturnType<typeof cloudView>;
