// Focus, aperture, viewpoint, tilt and tone controls over the decoded light field.
import { apertureRadius, focusHalfWidth, fNumberForRadius, formatFNumber } from "./aperture";
import { cloudView } from "./cloud-view";
import { depthView } from "./depth-view";
import { decodeViews, VIEW_RADIUS } from "./gpu/decode";
import { measureDepth } from "./gpu/depth";
import { gpuDevice } from "./gpu/device";
import { focusFinder } from "./gpu/focus";
import refocusCode from "./gpu/refocus.wgsl?raw";
import toneCode from "./gpu/tone.wgsl?raw";
import { screen } from "./gpu/screen";
import type { Lattice } from "./grid";
import { histogram } from "./histogram";
import { LEVEL, slopeAt, type Tilt, tiltThrough } from "./tilt";
import type { Timings } from "./timings";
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
  const draw = screen(device, canvas, toneCode + refocusCode, 64);
  const linear = device.createSampler({ magFilter: "linear", minFilter: "linear" });
  const array = views.createView({ dimension: "2d-array" });
  let center: [number, number] = [0, 0];
  let tilt: Tilt = LEVEL;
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
        ...tilt.gradient,
        ...tilt.pivot,
      ]),
      array,
      linear,
    );
    levels.update(canvas); // readable only in the same task as the draw
    cloud.update({
      focus: focus.value(),
      halfWidth: focusHalfWidth(radius),
      tilt,
      tone: [2 ** exposure.value(), ...[contrast, highlights, shadows, whites, blacks].map((s) => s.value() / 100)],
    });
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

  const cloud = cloudView(device, views, VIEW_RADIUS);
  const depth = depthView(levels.node, cloud, views.width, views.height);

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

  const focusRange = { min: -2, max: 2, step: 0.02 };
  const focus = slider("Focus (near ↔ far)", {
    ...focusRange,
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
    tilt = LEVEL;
    asked++;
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
  // what a pointer on the picture does
  const tools = {
    focus: ["Focus", "Click or drag to focus on what's under the pointer"],
    reframe: ["Reframe", "Drag to look around · double-click here or on the button to recenter"],
    tilt: ["Tilt", "Drag from one subject to another · double-click here or on the button to level"],
    inspect: ["Inspect", "Point at the picture to read a pixel"],
  } as const;
  type Tool = keyof typeof tools;
  let tool: Tool = "focus";

  /** a pointer position in output pixels, kept inside the picture */
  const pixelAt = (e: PointerEvent): [number, number] => {
    const [x, y] = pointInPicture(canvas, e);
    const inside = (v: number, size: number) => Math.min(size - 1, Math.max(0, v * size));
    return [inside(x, canvas.width), inside(y, canvas.height)];
  };

  // measuring takes a moment; only the newest request may change the picture
  let asked = 0;
  const find = focusFinder(device, views, VIEW_RADIUS, focusRange);
  const measure = (point: [number, number]) => find(point, center, slopeAt(tilt, focus.value(), point));
  const focusOn = async (point: [number, number]) => {
    const mine = ++asked;
    const slope = await measure(point);
    if (mine !== asked || destroyed) return;
    // a tilted plane keeps its angle and slides until it passes through here
    tilt = { gradient: tilt.gradient, pivot: point };
    focus.set(slope);
    render();
  };
  // While dragging, do one measurement at a time and then go straight to the
  // newest. Starting one per movement would finish none in time.
  let wanted: (() => Promise<void>) | undefined;
  let following = false;
  const follow = async (job: () => Promise<void>) => {
    wanted = job;
    if (following) return;
    following = true;
    try {
      while (wanted && !destroyed) {
        const next = wanted;
        wanted = undefined;
        await next();
      }
    } finally {
      following = false;
    }
  };
  // the slope where a tilt drag began, measured once, before the picture changes
  let atStart: Promise<number> | undefined;
  const tiltTo = (end: [number, number]) => {
    const a = dragStart;
    const measured = atStart;
    // too short a drag would make a wild tilt out of a little measuring error
    if (!a || !measured || Math.hypot(end[0] - a[0], end[1] - a[1]) <= canvas.width / 25) return;
    void follow(async () => {
      const mine = ++asked;
      const [atA, atB] = await Promise.all([measured, measure(end)]);
      if (mine !== asked || destroyed) return;
      tilt = tiltThrough(a, atA, end, atB);
      focus.set(atA);
      render();
    });
  };

  const svg = (tag: string, attributes: Record<string, string | number> = {}) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
    return node;
  };
  const overlay = svg("svg", { viewBox: `0 0 ${canvas.width} ${canvas.height}`, "aria-hidden": "true" });
  let dragStart: [number, number] | undefined;
  const showLine = (a?: [number, number], b?: [number, number]) => {
    if (!a || !b) return overlay.replaceChildren();
    const dot = ([cx, cy]: [number, number]) => svg("circle", { cx, cy, r: canvas.width / 150 });
    overlay.replaceChildren(svg("line", { x1: a[0], y1: a[1], x2: b[0], y2: b[1] }), dot(a), dot(b));
  };

  const readout = el("p");
  readout.className = "note";
  const picked = el("canvas");
  picked.width = picked.height = 1;
  const pick = picked.getContext("2d", { willReadFrequently: true })!;
  let under: [number, number] | undefined;
  let inspecting = 0;
  const inspect = () => {
    inspecting ||= requestAnimationFrame(() => {
      inspecting = 0;
      if (!under || destroyed) return;
      paint(); // the canvas is only readable in the same task as a draw
      pick.clearRect(0, 0, 1, 1);
      pick.drawImage(canvas, Math.floor(under[0]), Math.floor(under[1]), 1, 1, 0, 0, 1, 1);
      const rgb = pick.getImageData(0, 0, 1, 1).data;
      levels.mark(rgb);
      readout.textContent = `x ${Math.floor(under[0])}  y ${Math.floor(under[1])} · R ${rgb[0]}  G ${rgb[1]}  B ${rgb[2]}`;
    });
  };
  const stopInspecting = () => {
    under = undefined;
    levels.mark();
    readout.textContent = tools[tool][1];
  };

  /** undoes what a tool has done to the picture, if it does anything */
  const undo = (name: Tool) => {
    if (name === "reframe") center = [0, 0];
    else if (name === "tilt") {
      tilt = LEVEL;
      asked++; // a measurement on its way would tilt it again
    } else return;
    render();
  };

  const choices = el("div");
  choices.className = "choices";
  choices.setAttribute("role", "toolbar");
  choices.ariaLabel = "Picture tool";
  const choose = (next: Tool) => {
    tool = next;
    canvas.dataset.tool = next;
    canvas.title = tools[next][1];
    for (const button of choices.children) {
      button.setAttribute("aria-pressed", String((button as HTMLElement).dataset.tool === next));
    }
    dragStart = wanted = undefined;
    showLine();
    stopInspecting();
  };
  for (const name of Object.keys(tools) as Tool[]) {
    const button = el("button", tools[name][0]);
    button.dataset.tool = name;
    button.addEventListener("click", () => choose(name));
    button.addEventListener("dblclick", () => undo(name));
    choices.append(button);
  }
  const toolbar = el("div");
  toolbar.append(choices, readout);
  choose(tool);

  canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    if (tool === "reframe") move(e);
    else if (tool === "focus") {
      const point = pixelAt(e);
      void follow(() => focusOn(point));
    } else if (tool === "tilt") {
      dragStart = pixelAt(e);
      atStart = measure(dragStart);
    }
    else {
      under = pixelAt(e);
      inspect();
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    const held = canvas.hasPointerCapture(e.pointerId);
    if (tool === "reframe" && held) move(e);
    else if (tool === "focus" && held) {
      const point = pixelAt(e);
      void follow(() => focusOn(point));
    } else if (tool === "tilt" && held) {
      const end = pixelAt(e);
      showLine(dragStart, end);
      tiltTo(end);
    }
    else if (tool === "inspect") {
      under = pixelAt(e);
      inspect();
    }
  });
  canvas.addEventListener("pointerup", (e) => {
    if (tool !== "tilt" || !dragStart) return;
    tiltTo(pixelAt(e));
    dragStart = undefined;
    showLine();
  });
  canvas.addEventListener("pointercancel", () => {
    dragStart = undefined;
    showLine();
  });
  canvas.addEventListener("pointerleave", () => {
    if (tool === "inspect") stopInspecting();
  });
  canvas.addEventListener("dblclick", () => undo(tool));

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
  const background = async (timed: Timings) => {
    const start = performance.now();
    try {
      const map = await measureDepth(
        device,
        views,
        VIEW_RADIUS,
        { ...focusRange, step: 0.04 },
        depth.progress,
        () => destroyed,
      );
      if (!map) return;
      await depth.show(map);
      render(); // the cloud needs to hear where the focus is
      timed.note("Depth map (background)", `${((performance.now() - start) / 1000).toFixed(2)} s`);
    } catch (error) {
      if (!destroyed) depth.fail(error instanceof Error ? error.message : String(error));
    }
  };
  const destroy = () => {
    destroyed = true;
    appeared.disconnect();
    cancelAnimationFrame(pending);
    cancelAnimationFrame(inspecting);
    cloud.destroy();
    depth.destroy();
    views.destroy();
  };
  const stage = el("div");
  stage.className = "picture";
  stage.append(canvas, overlay);
  return { label: "Photo", stage, controls, tools: toolbar, histogram: depth.node, background, show: render, destroy };
}
