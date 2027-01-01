// Plain arithmetic on depth maps.

/**
 * How far from the best step the true minimum lies, -0.5 to 0.5, from a
 * parabola through it and its neighbours. Negative neighbours are missing ones.
 */
export function refineStep(before: number, best: number, after: number): number {
  const curve = before - 2 * best + after;
  if (before < 0 || after < 0 || curve <= 0) return 0;
  return Math.min(0.5, Math.max(-0.5, (before - after) / (2 * curve)));
}

/**
 * Replaces doubtful values with their surroundings: averages into ever coarser
 * maps weighted by confidence, then hands them back down where it was low.
 */
export function fillDepth(values: Float32Array, confidence: Float32Array, width: number, height: number): Float32Array {
  const filled = Float32Array.from(values);
  if (width === 1 && height === 1) return filled;
  const w = Math.ceil(width / 2);
  const h = Math.ceil(height / 2);
  const coarse = new Float32Array(w * h);
  const weight = new Float32Array(w * h);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const j = (y >> 1) * w + (x >> 1);
      coarse[j]! += values[i]! * confidence[i]!;
      weight[j]! += confidence[i]!;
    }
  }
  for (let j = 0; j < coarse.length; j++) {
    coarse[j] = weight[j]! > 0 ? coarse[j]! / weight[j]! : 0;
    weight[j] = Math.min(1, weight[j]!);
  }
  const around = fillDepth(coarse, weight, w, h);
  // blend between coarse neighbours, so filled areas don't come out in blocks
  const at = (x: number, y: number) =>
    around[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))]!;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const own = Math.min(1, confidence[i]! * 4);
      if (own === 1) continue;
      const cx = (x - 0.5) / 2;
      const cy = (y - 0.5) / 2;
      const x0 = Math.floor(cx);
      const y0 = Math.floor(cy);
      const fx = cx - x0;
      const fy = cy - y0;
      const near =
        (1 - fy) * ((1 - fx) * at(x0, y0) + fx * at(x0 + 1, y0)) +
        fy * ((1 - fx) * at(x0, y0 + 1) + fx * at(x0 + 1, y0 + 1));
      filled[i] = own * values[i]! + (1 - own) * near;
    }
  }
  return filled;
}

/** Near is white and far is black, stretched over all but the extreme 1%s. */
export function depthGray(slope: Float32Array): Uint8ClampedArray<ArrayBuffer> {
  const sorted = Float32Array.from(slope).sort();
  const near = sorted[Math.floor(0.01 * (sorted.length - 1))]!;
  const far = sorted[Math.ceil(0.99 * (sorted.length - 1))]!;
  const rgba = new Uint8ClampedArray(slope.length * 4);
  slope.forEach((s, i) => {
    const v = (255 * (far - s)) / (far - near || 1);
    rgba.set([v, v, v, 255], 4 * i);
  });
  return rgba;
}

/** Each value becomes the middle one of the 5×5 around it, which drops specks. */
export function median5(values: Float32Array, width: number, height: number): Float32Array {
  const out = new Float32Array(values.length);
  const window = new Float32Array(25);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let n = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const row = Math.min(height - 1, Math.max(0, y + dy)) * width;
        for (let dx = -2; dx <= 2; dx++) window[n++] = values[row + Math.min(width - 1, Math.max(0, x + dx))]!;
      }
      out[y * width + x] = window.sort()[12]!;
    }
  }
  return out;
}

/**
 * Rows `from` to `to` of a median that only listens to neighbours who look
 * alike, weighted by confidence. Depth steps then fall where the picture has
 * edges. Looks at every other pixel up to 8 away, in bins of 1/40 of a slope.
 */
export function likeMedian(
  values: Float32Array,
  weight: Float32Array,
  guide: Float32Array,
  width: number,
  height: number,
  out: Float32Array,
  from = 0,
  to = height,
): void {
  // by difference in brightness, in thousandths
  const likeness = Float32Array.from({ length: 1001 }, (_, i) => Math.exp(-((i / 50) ** 2) / 2));
  const bins = new Float32Array(321); // slopes -4 to 4
  for (let y = from; y < to; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      bins.fill(0);
      let total = 0;
      for (let yy = y - 8; yy <= y + 8; yy += 2) {
        if (yy < 0 || yy >= height) continue;
        for (let xx = x - 8; xx <= x + 8; xx += 2) {
          if (xx < 0 || xx >= width) continue;
          const j = yy * width + xx;
          const w = weight[j]! * likeness[Math.min(1000, (Math.abs(guide[j]! - guide[i]!) * 1000) | 0)]!;
          bins[Math.max(0, Math.min(320, Math.round((values[j]! + 4) * 40)))]! += w;
          total += w;
        }
      }
      let bin = 0;
      for (let sum = bins[0]!; sum < total / 2; sum += bins[++bin]!);
      out[i] = bin / 40 - 4;
    }
  }
}

/**
 * The measured map made presentable: specks out, doubts filled, edges snapped.
 * Works in slices, so that the page stays responsive.
 */
export async function cleanDepth({
  width,
  height,
  slope,
  confidence,
  guide,
  min,
  max,
}: {
  width: number;
  height: number;
  slope: Float32Array;
  confidence: Float32Array;
  guide: Float32Array;
  /** the ends of the search */
  min: number;
  max: number;
}): Promise<Float32Array> {
  // a best slope at either end of the search is no minimum at all
  const trusted = confidence.map((c, i) => (c < 0.005 || slope[i]! < min + 0.06 || slope[i]! > max - 0.06 ? 0 : c));
  const filled = fillDepth(median5(slope, width, height), trusted, width, height);
  const weight = trusted.map((c) => c + 0.02);
  const out = new Float32Array(filled.length);
  for (let y = 0; y < height; y += 32) {
    await new Promise((resolve) => setTimeout(resolve));
    likeMedian(filled, weight, guide, width, height, out, y, Math.min(height, y + 32));
  }
  return out;
}
