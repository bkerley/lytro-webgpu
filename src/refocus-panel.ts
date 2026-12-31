// Focus, aperture and viewpoint controls over the decoded light field.
import { decodeViews, VIEW_RADIUS } from "./gpu/decode";
import { gpuDevice } from "./gpu/device";
import refocusCode from "./gpu/refocus.wgsl?raw";
import { screen } from "./gpu/screen";
import type { Lattice } from "./grid";
import { el, slider } from "./ui";

export async function refocusPanel(sensor: GPUTexture, lattice: Lattice, name: string) {
  const device = await gpuDevice();
  const views = await decodeViews(device, sensor, lattice);

  const canvas = el("canvas");
  canvas.width = views.width;
  canvas.height = views.height;
  canvas.className = "refocus";
  const draw = screen(device, canvas, refocusCode, 32);
  const linear = device.createSampler({ magFilter: "linear", minFilter: "linear" });
  const array = views.createView({ dimension: "2d-array" });
  let center: [number, number] = [0, 0];

  const focus = slider("Focus", -2, 2, 0.02, 0, () => render());
  const aperture = slider("Aperture", 0.5, VIEW_RADIUS, 0.1, VIEW_RADIUS - 1, () => render());
  const exposure = slider("Exposure (stops)", -3, 3, 0.1, 0, () => render());
  const render = () =>
    draw(
      new Float32Array([...center, aperture.value(), focus.value(), 2 ** exposure.value(), VIEW_RADIUS, 0, 0]),
      array,
      linear,
    );

  // drag the scene: the foreground follows the pointer, like turning an object
  const move = (e: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    let x = -((e.clientX - box.left) / box.width - 0.5) * 2 * VIEW_RADIUS;
    let y = -((e.clientY - box.top) / box.height - 0.5) * 2 * VIEW_RADIUS;
    const over = Math.hypot(x, y) / (VIEW_RADIUS - 1);
    if (over > 1) [x, y] = [x / over, y / over];
    center = [x, y];
    render();
  };
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    move(e);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (canvas.hasPointerCapture(e.pointerId)) move(e);
  });
  canvas.addEventListener("dblclick", () => {
    center = [0, 0];
    render();
  });

  const save = el("button", "Save PNG");
  save.addEventListener("click", () => {
    render(); // the canvas is only readable in the same task as a draw
    canvas.toBlob((blob) => {
      if (!blob) return;
      const link = el("a");
      link.href = URL.createObjectURL(blob);
      link.download = `${name.replace(/\.lfr$/i, "")}-focus${focus.value()}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });
  });
  render();

  const node = el("div");
  node.append(
    el("h3", "Refocus"),
    el("p", "Drag the picture to look around; double-click to recenter. Focus runs from near (left) to far (right), and a wide aperture blurs more."),
    canvas,
    focus.node,
    aperture.node,
    exposure.node,
    save,
  );
  return { node, destroy: () => views.destroy() };
}
