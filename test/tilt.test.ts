import { describe, expect, it } from "vitest";
import { LEVEL, slopeAt, tiltThrough, under } from "../src/tilt";

describe("tilted focus", () => {
  it("finds what is under the pointer from off center", () => {
    expect(under([100, 50], [3, 0], 0.5, 0.5)).toEqual([100, 50]);
    expect(under([100, 50], [3, -2], 1, -1)).toEqual([106, 46]);
    expect(under([100, 50], [0, 0], 2, -2)).toEqual([100, 50]);
  });

  it("passes through both points", () => {
    const tilt = tiltThrough([100, 50], -0.4, [400, 250], 0.8);
    expect(slopeAt(tilt, -0.4, [100, 50])).toBeCloseTo(-0.4);
    expect(slopeAt(tilt, -0.4, [400, 250])).toBeCloseTo(0.8);
  });

  it("does not change at right angles to the line between them", () => {
    const tilt = tiltThrough([0, 0], 0, [10, 0], 1);
    expect(slopeAt(tilt, 0, [5, 999])).toBeCloseTo(0.5);
  });

  it("is the focus everywhere when level", () => {
    expect(slopeAt(LEVEL, 1.2, [300, 200])).toBe(1.2);
  });
});
