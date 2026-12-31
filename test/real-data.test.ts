// Runs against your own files when LYTRO_DATA is mounted at /data; skipped otherwise.
import { existsSync, openAsBlob, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findWhiteImage, readCalibration } from "../src/lfp/calibration";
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
});

describe.skipIf(!previews.length)("real .LFP files", () => {
  it("each has a focal stack", async () => {
    for (const name of previews) {
      const picture = await readPicture(await open(name));
      expect(picture.focalStack.length, name).toBeGreaterThan(0);
    }
  }, 60_000);
});
