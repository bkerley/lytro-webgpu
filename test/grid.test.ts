// Checks the Rust grid fit on a real white image against PlenoptiCam's
// centroids for the same file, when both are present under /data.
import { existsSync, openAsBlob, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findWhiteImage, readCalibration } from "../src/lfp/calibration";
import { readPicture } from "../src/lfp/picture";
import { latticeSeed } from "../src/grid";
import { fit_white_image, initSync } from "../src/wasm/grid";

const DIR = "/data";
const names = existsSync(DIR) ? readdirSync(DIR) : [];
const tar = names.find((n) => /\.tar$/i.test(n));
// IMG_0480 is the shot PlenoptiCam has been run on here; fall back to any
const shot = names.find((n) => n === "IMG_0480.LFR") ?? names.find((n) => /\.lfr$/i.test(n));

describe.skipIf(!tar || !shot)("grid fit on a real white image", () => {
  it("fits well, and agrees with PlenoptiCam if its output is there", async () => {
    initSync({ module: readFileSync(new URL("../src/wasm/grid_bg.wasm", import.meta.url)) });
    const picture = await readPicture(await openAsBlob(`${DIR}/${shot}`));
    const calibration = await readCalibration(await openAsBlob(`${DIR}/${tar}`));
    const white = findWhiteImage(calibration, picture.geometryRef!)!;
    const { width, height } = picture.metadata.image;
    const { pitch, rotation } = latticeSeed(picture.metadata);
    const bytes = new Uint8Array(await white.raw.arrayBuffer());

    const [ox, oy, ax, ay, bx, by, rms, lenses] = fit_white_image(bytes, width, height, pitch, rotation);
    console.log({ a: [ax, ay], b: [bx, by], rms, lenses });
    expect(rms).toBeLessThan(0.5);

    const reference = `${DIR}/${calibration.serialNumber}/${white.name.toLowerCase().replace(".raw", ".json")}`;
    if (!existsSync(reference)) return;
    const det = ax! * by! - bx! * ay!;
    // [y, x, row, column] per lens
    const distances = (JSON.parse(readFileSync(reference, "utf8")).mic_list as number[][]).map(([y, x]) => {
      const i = Math.round(((x! - ox!) * by! - bx! * (y! - oy!)) / det);
      const j = Math.round((ax! * (y! - oy!) - (x! - ox!) * ay!) / det);
      return Math.hypot(ox! + i * ax! + j * bx! - x!, oy! + i * ay! + j * by! - y!);
    });
    distances.sort((a, b) => a - b);
    const median = distances[distances.length >> 1]!;
    console.log({ compared: distances.length, median, p99: distances[Math.floor(distances.length * 0.99)] });
    expect(median).toBeLessThan(0.75);
  }, 120_000);
});
