// What the file itself carries: Lytro's renders and depth map.
import type { DepthMap, FocalImage, Picture } from "./lfp/picture";
import { el, group, type Panel, slider } from "./ui";

function image(url: string, alt: string): HTMLImageElement {
  const img = el("img");
  img.src = url;
  img.alt = alt;
  return img;
}

function thumbnailPanel(jpeg: Blob): Panel {
  const url = URL.createObjectURL(jpeg);
  return {
    label: "Thumbnail",
    stage: image(url, "Embedded thumbnail"),
    controls: el("div"),
    destroy: () => URL.revokeObjectURL(url),
  };
}

function focalPanel(stack: FocalImage[]): Panel {
  const urls = stack.map((s) => URL.createObjectURL(s.jpeg));
  const img = el("img");
  const focus = slider("Focus", {
    min: 0,
    max: stack.length - 1,
    step: 1,
    value: Math.floor(stack.length / 2),
    format: (i) => String(stack[i]!.focus),
    change: () => show(),
  });
  const show = () => {
    img.src = urls[focus.value()]!;
    img.alt = `Lytro's render at focus ${stack[focus.value()]!.focus}`;
  };
  show();
  return {
    label: "Lytro's renders",
    stage: img,
    controls: group("Focal stack", focus.node),
    destroy: () => urls.forEach((u) => URL.revokeObjectURL(u)),
  };
}

function depthPanel({ width, height, values }: DepthMap): Panel {
  const canvas = el("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.className = "depth";
  const min = values.reduce((a, b) => Math.min(a, b), Infinity);
  const max = values.reduce((a, b) => Math.max(a, b), -Infinity);
  const pixels = new ImageData(width, height);
  values.forEach((v, i) => {
    const g = Math.round((255 * (v - min)) / (max - min || 1));
    pixels.data.set([g, g, g, 255], i * 4);
  });
  canvas.getContext("2d")!.putImageData(pixels, 0, 0);
  return { label: "Depth", stage: canvas, controls: el("div"), destroy: () => {} };
}

export function previewPanels(picture: Picture): Panel[] {
  const panels: Panel[] = [];
  if (picture.focalStack.length) panels.push(focalPanel(picture.focalStack));
  else if (picture.thumbnail) panels.push(thumbnailPanel(picture.thumbnail));
  if (picture.depthMap) panels.push(depthPanel(picture.depthMap));
  return panels;
}
