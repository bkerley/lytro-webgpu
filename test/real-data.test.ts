// Runs against your own files when LYTRO_DATA is mounted at /data; skipped otherwise.
import { existsSync, openAsBlob, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { unpack10 } from "../src/gpu/params";
import { findWhiteImage, readCalibration } from "../src/lfp/calibration";
import { hotPixelMask } from "../src/lfp/hotpixels";
import { readPicture } from "../src/lfp/picture";

const DIR = "/data";
const names = existsSync(DIR) ? readdirSync(DIR) : [];
const shots = names.filter((n) => /\.lfr$/i.test(n));
const previews = names.filter((n) => /\.lfp$/i.test(n));
const tars = names.filter((n) => /\.tar$/i.test(n));
const open = (name: string) => openAsBlob(`${DIR}/${name}`);

describe.skipIf(!shots.length || !tars.length)("real .LFR files", () => {
  it("each matches a white image of the right size", async () => {
    const calibrations = await Promise.all(tars.map(async (t) => readCalibration(await open(t))));
    for (const name of shots) {
      const picture = await readPicture(await open(name));
      const cal = calibrations.find((c) => c.serialNumber === picture.serialNumber);
      expect(cal, name).toBeDefined();
      const white = findWhiteImage(cal!, picture.geometryRef!);
      expect(white, name).toBeDefined();
      expect(picture.raw?.size, name).toBe((7728 * 5368 * 10) / 8);
      expect(white!.raw.size, name).toBe(picture.raw!.size);
    }
  }, 120_000);

  // guards against reading the list with rows and columns the wrong way round
  it("the listed hot pixels read high in the raw", async () => {
    const picture = await readPicture(await open(shots[0]!));
    const calibrations = await Promise.all(tars.map(async (t) => readCalibration(await open(t))));
    const cal = calibrations.find((c) => c.serialNumber === picture.serialNumber)!;
    const [width, height] = [7728, 5368];
    const mask = hotPixelMask(await cal.files.get("HOTPIXEL.BIN")!.arrayBuffer(), width, height);
    const raw = new Uint8Array(await picture.raw!.arrayBuffer());

    // how far each pixel sits above its same-colour neighbours, on average
    const sum = [0, 0];
    const count = [0, 0];
    for (let y = 2; y < height - 2; y++) {
      for (let x = 2; x < width - 2; x++) {
        const i = y * width + x;
        const listed = (mask[i >>> 5]! >>> (i & 31)) & 1;
        const around = [i - 2, i + 2, i - 2 * width, i + 2 * width].map((j) => unpack10(raw, j));
        sum[listed]! += unpack10(raw, i) - around.reduce((a, b) => a + b) / 4;
        count[listed]!++;
      }
    }
    expect(sum[1]! / count[1]!).toBeGreaterThan(sum[0]! / count[0]! + 2);
  }, 120_000);
});

describe.skipIf(!previews.length)("real .LFP files", () => {
  it("each has a focal stack", async () => {
    for (const name of previews) {
      const picture = await readPicture(await open(name));
      expect(picture.focalStack.length, name).toBeGreaterThan(0);
    }
  }, 60_000);
});
