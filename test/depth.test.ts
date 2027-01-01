import { describe, expect, it } from "vitest";
import { depthGray, fillDepth, likeMedian, median5, refineStep } from "../src/depth";

describe("depth", () => {
  it("finds the bottom of a parabola between steps", () => {
    const cost = (x: number) => (x - 0.3) ** 2 + 1;
    expect(refineStep(cost(-1), cost(0), cost(1))).toBeCloseTo(0.3);
    expect(refineStep(-1, 1, 2)).toBe(0);
  });

  it("fills doubtful pixels from trusted ones and leaves those alone", () => {
    const values = new Float32Array(35).fill(9);
    const confidence = new Float32Array(35);
    values[0] = values[34] = 0.5;
    confidence[0] = confidence[34] = 1;
    for (const v of fillDepth(values, confidence, 7, 5)) expect(v).toBeCloseTo(0.5);
  });

  it("drops a lone speck", () => {
    const values = new Float32Array(49);
    values[24] = 5;
    expect(median5(values, 7, 7)[24]).toBe(0);
  });

  it("smooths noise but keeps a step that the picture also has", () => {
    const guide = Float32Array.from({ length: 400 }, (_, i) => (i % 20 < 10 ? 0 : 1));
    // the measured step sits two pixels off the picture's edge, plus noise
    const values = Float32Array.from({ length: 400 }, (_, i) => (i % 20 < 12 ? 0 : 1) + (i % 3) * 0.05 - 0.05);
    const out = new Float32Array(400);
    likeMedian(values, new Float32Array(400).fill(1), guide, 20, 20, out);
    expect(out[209]).toBeCloseTo(0, 0);
    expect(out[210]).toBeCloseTo(1, 0);
  });

  it("draws near as white and far as black", () => {
    const gray = depthGray(new Float32Array([-1, 0, 1]));
    expect([gray[0], gray[4], gray[8], gray[11]]).toEqual([255, 128, 0, 255]);
  });
});
