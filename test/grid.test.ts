// The grid fit on a drawn lattice, and on a real white image against
// PlenoptiCam's centroids for the same file when both are present under /data.
import { existsSync, openAsBlob, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findWhiteImage, readCalibration } from "../src/lfp/calibration";
import { readPicture } from "../src/lfp/picture";
import { latticeSeed } from "../src/grid";
import { fitWhiteImage } from "../src/grid-fit";

const DIR = "/data";
const names = existsSync(DIR) ? readdirSync(DIR) : [];
const tar = names.find((n) => /\.tar$/i.test(n));
// IMG_0480 is the shot PlenoptiCam has been run on here; fall back to any
const shot = names.find((n) => n === "IMG_0480.LFR") ?? names.find((n) => /\.lfr$/i.test(n));

/** A packed raw with one round lens image on every lattice point. */
function draw(width: number, height: number, origin: number[], pitch: number, angle: number): Uint8Array {
  const pixels = new Uint16Array(width * height).fill(64);
  const third = Math.PI / 3;
  for (let j = -60; j < 60; j++) {
    for (let i = -60; i < 60; i++) {
      const cx = origin[0]! + pitch * (i * Math.cos(angle) + j * Math.cos(angle + third));
      const cy = origin[1]! + pitch * (i * Math.sin(angle) + j * Math.sin(angle + third));
      for (let y = Math.round(cy) - 8; y <= Math.round(cy) + 8; y++) {
        for (let x = Math.round(cx) - 8; x <= Math.round(cx) + 8; x++) {
          if (x < 0 || y < 0 || x >= width || y >= height) continue;
          const v = 64 + 800 * Math.max(0, Math.min(1, 7 - Math.hypot(x - cx, y - cy)));
          pixels[y * width + x] = Math.max(pixels[y * width + x]!, v);
        }
      }
    }
  }
  const packed = new Uint8Array((width * height * 5) / 4);
  pixels.forEach((v, i) => {
    const group = Math.floor(i / 4) * 5;
    packed[group + (i % 4)] = v >> 2;
    packed[group + 4]! |= (v & 3) << (2 * (i % 4));
  });
  return packed;
}

describe("grid fit on a drawn lattice", () => {
  it("recovers it from a rough guess", () => {
    const [origin, pitch, angle] = [[203.3, 151.8], 14.29, -0.002];
    const fit = fitWhiteImage(draw(400, 300, origin, pitch, angle), 400, 300, 14.2, 0);

    expect(fit.rms).toBeLessThan(0.3);
    expect(Math.abs(fit.a[0] - pitch * Math.cos(angle))).toBeLessThan(0.01);
    expect(Math.abs(fit.b[1] - pitch * Math.sin(angle + Math.PI / 3))).toBeLessThan(0.01);
    // the fitted origin is some lens of the drawn lattice
    const dx = fit.origin[0] - origin[0]!;
    const dy = fit.origin[1] - origin[1]!;
    const row = dy / (pitch * Math.sin(Math.PI / 3));
    const column = dx / pitch - row / 2;
    expect(Math.abs(row - Math.round(row))).toBeLessThan(0.02);
    expect(Math.abs(column - Math.round(column))).toBeLessThan(0.02);
  });

  it("says so when there is no grid", () => {
    expect(() => fitWhiteImage(new Uint8Array(400 * 300 * 1.25), 400, 300, 14.2, 0)).toThrow(/microlens grid/);
  });
});

describe.skipIf(!tar || !shot)("grid fit on a real white image", () => {
  it("fits well, and agrees with PlenoptiCam if its output is there", async () => {
    const picture = await readPicture(await openAsBlob(`${DIR}/${shot}`));
    const calibration = await readCalibration(await openAsBlob(`${DIR}/${tar}`));
    const white = findWhiteImage(calibration, picture.geometryRef!)!;
    const { width, height } = picture.metadata.image;
    const { pitch, rotation } = latticeSeed(picture.metadata);
    const bytes = new Uint8Array(await white.raw.arrayBuffer());

    const { origin, a, b, rms, lenses } = fitWhiteImage(bytes, width, height, pitch, rotation);
    const [[ox, oy], [ax, ay], [bx, by]] = [origin, a, b];
    console.log({ a, b, rms, lenses });
    expect(rms).toBeLessThan(0.5);

    const reference = `${DIR}/${calibration.serialNumber}/${white.name.toLowerCase().replace(".raw", ".json")}`;
    if (!existsSync(reference)) return;
    const det = ax * by - bx * ay;
    // [y, x, row, column] per lens
    const distances = (JSON.parse(readFileSync(reference, "utf8")).mic_list as number[][]).map(([y, x]) => {
      const i = Math.round(((x! - ox) * by - bx * (y! - oy)) / det);
      const j = Math.round((ax * (y! - oy) - (x! - ox) * ay) / det);
      return Math.hypot(ox + i * ax + j * bx - x!, oy + i * ay + j * by - y!);
    });
    distances.sort((a, b) => a - b);
    const median = distances[distances.length >> 1]!;
    console.log({ compared: distances.length, median, p99: distances[Math.floor(distances.length * 0.99)] });
    expect(median).toBeLessThan(0.75);
  }, 120_000);
});
