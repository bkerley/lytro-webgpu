// Focus, aperture, viewpoint and tone controls over the decoded light field.
import { apertureRadius, fNumberForRadius, formatFNumber } from "./aperture";
import { decodeViews, VIEW_RADIUS } from "./gpu/decode";
import { gpuDevice } from "./gpu/device";
import refocusCode from "./gpu/refocus.wgsl?raw";
import { screen } from "./gpu/screen";
import type { Lattice } from "./grid";
import { histogram } from "./histogram";
import { el, group, type Panel, pointInPicture, slider } from "./ui";

export async function refocusPanel(
  sensor: GPUTexture,
  lattice: Lattice,
  name: string,
  lensFNumber: number,
): Promise<Panel> {
  const device = await gpuDevice();
  const views = await decodeViews(device, sensor, lattice);
  const pitch = Math.hypot(...lattice.a);

  const canvas = el("canvas");
  canvas.width = views.width;
  canvas.height = views.height;
  canvas.className = "refocus";
  canvas.title = "Drag to look around, double-click to recenter";
  const draw = screen(device, canvas, refocusCode, 48);
  const linear = device.createSampler({ magFilter: "linear", minFilter: "linear" });
  const array = views.createView({ dimension: "2d-array" });
  let center: [number, number] = [0, 0];
  const levels = histogram();
  let pending = 0;

  const paint = () => {
    if (!canvas.isConnected) return; // nothing would be shown
    const radius = apertureRadius(fNumber(), lensFNumber, pitch);
    draw(
      new Float32Array([
        ...center,
        radius,
        focus.value(),
        2 ** exposure.value(),
        VIEW_RADIUS,
        ...[contrast, highlights, shadows, whites, blacks].map((s) => s.value() / 100),
        0,
      ]),
      array,
      linear,
    );
    levels.update(canvas); // readable only in the same task as the draw
  };
  // at most once a frame, however fast the sliders move
  const render = () => {
    pending ||= requestAnimationFrame(() => {
      pending = 0;
      paint();
    });
  };
  // A frame drawn before the canvas is on screen can be lost (seen as a black
  // picture in Safari), so draw when it gets its size and once more after that.
  const appeared = new ResizeObserver(() => {
    render();
    requestAnimationFrame(() => requestAnimationFrame(() => destroyed || render()));
  });
  appeared.observe(canvas);
  let destroyed = false;

  // the slider counts in stops, so equal travel is an equal change in blur
  const widest = fNumberForRadius(VIEW_RADIUS + 0.5, lensFNumber, pitch);
  const narrowest = fNumberForRadius(0.5, lensFNumber, pitch);
  const stops = (n: number) => 2 * Math.log2(n);
  const fromStops = (s: number) => 2 ** (s / 2);
  const aperture = slider("Aperture", {
    min: stops(widest),
    max: stops(narrowest),
    step: 0.01,
    value: stops(2.8),
    format: (s) => formatFNumber(fromStops(s)),
    change: render,
  });
  const fNumber = () => fromStops(aperture.value());

  const focus = slider("Focus (near ↔ far)", {
    min: -2,
    max: 2,
    step: 0.02,
    value: 0,
    format: (v) => v.toFixed(2),
    change: render,
  });
  const exposure = slider("Exposure", {
    min: -3,
    max: 3,
    step: 0.05,
    value: 0,
    format: (v) => `${v > 0 ? "+" : ""}${v.toFixed(2)}`,
    change: render,
  });
  const toneSlider = (label: string) =>
    slider(label, { min: -100, max: 100, step: 1, value: 0, format: (v) => `${v > 0 ? "+" : ""}${v}`, change: render });
  const contrast = toneSlider("Contrast");
  const highlights = toneSlider("Highlights");
  const shadows = toneSlider("Shadows");
  const whites = toneSlider("Whites");
  const blacks = toneSlider("Blacks");

  const reset = el("button", "Reset");
  reset.addEventListener("click", () => {
    [focus, aperture, exposure, contrast, highlights, shadows, whites, blacks].forEach((s) => s.reset());
    center = [0, 0];
    render();
  });

  const move = (e: PointerEvent) => {
    // drag the scene: the foreground follows the pointer, like turning an object
    const [px, py] = pointInPicture(canvas, e);
    let x = -(px - 0.5) * 2 * VIEW_RADIUS;
    let y = -(py - 0.5) * 2 * VIEW_RADIUS;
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

  const save = el("button", "Export PNG");
  save.addEventListener("click", () => {
    paint(); // the canvas is only readable in the same task as a draw
    canvas.toBlob((blob) => {
      if (!blob) return;
      const link = el("a");
      link.href = URL.createObjectURL(blob);
      const stem = name.replace(/\.lfr$/i, "");
      link.download = `${stem}-${formatFNumber(fNumber()).replace("/", "")}-focus${focus.value()}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });
  });

  const buttons = el("div");
  buttons.className = "buttons";
  buttons.append(reset, save);
  const controls = el("div");
  controls.append(
    group("Lens", focus.node, aperture.node),
    group("Light", exposure.node, contrast.node, highlights.node, shadows.node, whites.node, blacks.node),
    buttons,
  );
  const destroy = () => {
    destroyed = true;
    appeared.disconnect();
    cancelAnimationFrame(pending);
    views.destroy();
  };
  return { label: "Photo", stage: canvas, controls, histogram: levels.node, show: render, destroy };
}
