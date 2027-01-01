// Fits a hexagonal lattice of microlens centers to a white image.
//
// The lattice is `center(i, j) = origin + i * a + j * b`, in pixel-index
// coordinates, with `a` pointing along a lens row and `b` 60 degrees from it.

type Point = [number, number];

export interface Fit {
  origin: Point;
  a: Point;
  b: Point;
  /** root mean square distance between found and fitted centers, in pixels */
  rms: number;
  lenses: number;
}

/** All of a raw in Lytro's 10-bit packing: four high bytes, then their low bits. */
function unpack(packed: Uint8Array): Uint16Array {
  const out = new Uint16Array((packed.length / 5) * 4);
  for (let g = 0, i = 0; g < packed.length; g += 5, i += 4) {
    const low = packed[g + 4]!;
    out[i] = (packed[g]! << 2) | (low & 3);
    out[i + 1] = (packed[g + 1]! << 2) | ((low >> 2) & 3);
    out[i + 2] = (packed[g + 2]! << 2) | ((low >> 4) & 3);
    out[i + 3] = (packed[g + 3]! << 2) | ((low >> 6) & 3);
  }
  return out;
}

/** Least squares for `value = k0 + k1 * i + k2 * j`, given flat [i, j, value] triples. */
function solve(points: number[]): [number, number, number] | undefined {
  const m = [0, 1, 2].map(() => [0, 0, 0]);
  const rhs = [0, 0, 0];
  for (let p = 0; p < points.length; p += 3) {
    const row = [1, points[p]!, points[p + 1]!];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) m[r]![c]! += row[r]! * row[c]!;
      rhs[r]! += row[r]! * points[p + 2]!;
    }
  }
  const det = ([a, b, c]: number[][]) =>
    a![0]! * (b![1]! * c![2]! - b![2]! * c![1]!) -
    a![1]! * (b![0]! * c![2]! - b![2]! * c![0]!) +
    a![2]! * (b![0]! * c![1]! - b![1]! * c![0]!);
  const d = det(m);
  if (Math.abs(d) < 1e-9) return undefined;
  // Cramer's rule
  const k = (column: number) => det(m.map((row, r) => row.with(column, rhs[r]!))) / d;
  return [k(0), k(1), k(2)];
}

/**
 * `pitch` (pixels) and `rotation` (radians) come from the shot's metadata and
 * only need to be roughly right.
 */
export function fitWhiteImage(
  packed: Uint8Array,
  width: number,
  height: number,
  pitch: number,
  rotation: number,
): Fit {
  const fail = () => new Error("Could not find the microlens grid in the white image");
  if (packed.length !== (width * height * 10) / 8 || !(pitch >= 4 && pitch <= 64)) throw fail();
  const pixels = unpack(packed);
  const radius = pitch * 0.4;

  // Sum of the 2x2 Bayer quad at (x, y), which cancels the color mosaic.
  // It is centered at (x + 0.5, y + 0.5).
  const quad = (x: number, y: number) => {
    const i = y * width + x;
    return pixels[i]! + pixels[i + 1]! + pixels[i + width]! + pixels[i + width + 1]!;
  };

  /** Mean shift from a guess to the brightness centroid of one lens image. */
  const centroid = (cx: number, cy: number): Point | undefined => {
    // not Math.hypot, which is much slower and this is the inner loop
    const weight = (dx: number, dy: number) => radius + 0.5 - Math.sqrt(dx * dx + dy * dy);
    for (let step = 0; step < 10; step++) {
      const margin = radius + 2;
      if (cx < margin || cy < margin || cx > width - margin || cy > height - margin) return undefined;
      const left = Math.floor(cx - radius - 0.5);
      const right = Math.ceil(cx + radius - 0.5);
      const top = Math.floor(cy - radius - 0.5);
      const bottom = Math.ceil(cy + radius - 0.5);

      let floor = Number.MAX_VALUE;
      for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) {
          if (weight(x + 0.5 - cx, y + 0.5 - cy) > 0) floor = Math.min(floor, quad(x, y));
        }
      }
      let sum = 0;
      let sx = 0;
      let sy = 0;
      for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) {
          const dx = x + 0.5 - cx;
          const dy = y + 0.5 - cy;
          // a soft edge keeps the result from snapping to whole pixels
          const w = Math.min(1, weight(dx, dy));
          if (w <= 0) continue;
          const v = w * (quad(x, y) - floor);
          sum += v;
          sx += v * dx;
          sy += v * dy;
        }
      }
      if (sum <= 0) return undefined;
      cx += sx / sum;
      cy += sy / sum;
      if (Math.hypot(sx / sum, sy / sum) < 0.005) break;
    }
    return [cx, cy];
  };

  // any lens near the middle will do as the origin: start at the brightest spot
  const middle: Point = [Math.floor(width / 2), Math.floor(height / 2)];
  const around = Math.floor(pitch);
  let brightest = 0;
  let peak = middle;
  for (let y = middle[1] - around; y < middle[1] + around; y++) {
    for (let x = middle[0] - around; x < middle[0] + around; x++) {
      const v = quad(x, y);
      if (v > brightest) [brightest, peak] = [v, [x + 0.5, y + 0.5]];
    }
  }
  const seed = centroid(...peak);
  if (!seed) throw fail();

  const third = Math.PI / 3;
  let [ox, oy] = seed;
  let [ax, ay] = [pitch * Math.cos(rotation), pitch * Math.sin(rotation)];
  let [bx, by] = [pitch * Math.cos(rotation + third), pitch * Math.sin(rotation + third)];

  // Fit near the seed first, where an error in the guess cannot add up to a
  // whole lens, then widen.
  const corner = Math.hypot(width / 2, height / 2);
  let rms = 0;
  let lenses = 0;
  for (const rings of [8, 8, 24, 72, 216, Infinity, Infinity]) {
    const reach = Math.min(rings * pitch, corner);
    const span = Math.ceil((2 * reach) / pitch) + 2;
    // about a thousand lenses are plenty, and each one costs
    const stride = Math.max(1, Math.ceil(reach / pitch / 20));
    const xs: number[] = [];
    const ys: number[] = [];
    let squared = 0;
    for (let j = -span; j <= span; j += stride) {
      for (let i = -span; i <= span; i += stride) {
        const gx = ox + i * ax + j * bx;
        const gy = oy + i * ay + j * by;
        if (Math.hypot(gx - seed[0], gy - seed[1]) > reach) continue;
        const found = centroid(gx, gy);
        if (!found) continue;
        const off = Math.hypot(found[0] - gx, found[1] - gy);
        if (off > pitch * 0.25) continue;
        squared += off * off;
        xs.push(i, j, found[0]);
        ys.push(i, j, found[1]);
      }
    }
    lenses = xs.length / 3;
    const x = solve(xs);
    const y = solve(ys);
    if (lenses < 12 || !x || !y) throw fail();
    [ox, ax, bx] = x;
    [oy, ay, by] = y;
    rms = Math.sqrt(squared / lenses);
  }
  return { origin: [ox, oy], a: [ax, ay], b: [bx, by], rms, lenses };
}
