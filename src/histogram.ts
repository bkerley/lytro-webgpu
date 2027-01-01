// Overlaid red, green and blue histograms of what is on the picture canvas.
import { el } from "./ui";

/** 256 counts for each of red, green and blue. */
export function countLevels(rgba: Uint8ClampedArray): Uint32Array[] {
  const counts = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  for (let i = 0; i < rgba.length; i += 4) {
    for (let c = 0; c < 3; c++) counts[c]![rgba[i + c]!]!++;
  }
  return counts;
}

export function histogram() {
  const node = el("canvas");
  node.className = "histogram";
  node.width = 256;
  node.height = 96;
  node.setAttribute("role", "img");
  node.ariaLabel = "Histogram of red, green and blue";
  const plot = node.getContext("2d")!;
  const sample = el("canvas");
  const pixels = sample.getContext("2d", { willReadFrequently: true })!;

  let counts: Uint32Array[] = [];
  let marked: ArrayLike<number> | undefined;

  const plotAll = () => {
    // scale to the tallest bar that isn't clipping, so a spike at either end
    // doesn't flatten everything else
    const peak = Math.max(1, ...counts.flatMap((c) => [...c.subarray(1, 255)]));

    plot.clearRect(0, 0, node.width, node.height);
    plot.globalCompositeOperation = "lighter"; // overlaps mix towards white
    counts.forEach((channel, c) => {
      plot.fillStyle = ["#b3261e", "#1e8e3e", "#1a5fd0"][c]!;
      plot.beginPath();
      plot.moveTo(0, node.height);
      channel.forEach((n, x) => plot.lineTo(x + 0.5, node.height * (1 - Math.min(1, n / peak))));
      plot.lineTo(node.width, node.height);
      plot.fill();
    });
    if (!marked) return;
    plot.globalCompositeOperation = "source-over";
    ["#ff6961", "#5ee07a", "#6ea8ff"].forEach((color, c) => {
      const x = Math.min(node.width - 2, Math.max(0, marked![c]! - 1));
      plot.fillStyle = "#ffffff30";
      plot.fillRect(x - 3, 0, 8, node.height);
      plot.fillStyle = color;
      plot.fillRect(x, 0, 2, node.height);
    });
  };

  /** Shows where one pixel's red, green and blue fall, until called with nothing. */
  const mark = (rgb?: ArrayLike<number>) => {
    marked = rgb;
    plotAll();
  };

  /** `source` must have been drawn in the current task if it is a WebGPU canvas. */
  const update = (source: HTMLCanvasElement) => {
    sample.width = source.width >> 1;
    sample.height = source.height >> 1;
    pixels.imageSmoothingEnabled = false; // averaging would narrow the spread
    pixels.drawImage(source, 0, 0, sample.width, sample.height);
    counts = countLevels(pixels.getImageData(0, 0, sample.width, sample.height).data);
    plotAll();
  };
  return { node, update, mark };
}
