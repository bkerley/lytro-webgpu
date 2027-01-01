import { describe, expect, it } from "vitest";
import { countLevels } from "../src/histogram";

describe("histogram", () => {
  it("counts each channel and ignores alpha", () => {
    const [r, g, b] = countLevels(new Uint8ClampedArray([0, 128, 255, 9, 0, 7, 255, 9]));
    expect([r![0], g![128], g![7], b![255]]).toEqual([2, 1, 1, 2]);
    expect(r!.reduce((a, n) => a + n)).toBe(2);
  });
});
