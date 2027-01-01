import { describe, expect, it } from "vitest";
import { hotPixelMask } from "../src/lfp/hotpixels";

function list(...pixels: [number, number][]): ArrayBuffer {
  const view = new DataView(new ArrayBuffer(4 + pixels.length * 4));
  view.setUint32(0, pixels.length, true);
  pixels.forEach(([x, y], i) => {
    view.setUint16(4 + i * 2, x, true);
    view.setUint16(4 + (pixels.length + i) * 2, y, true);
  });
  return view.buffer;
}

describe("HOTPIXEL.BIN", () => {
  it("sets one bit per listed pixel", () => {
    // pixel 0, pixel 31 and pixel 8 * 2 + 3
    const mask = hotPixelMask(list([0, 0], [7, 3], [3, 2]), 8, 8);
    expect([...mask]).toEqual([(1 | (1 << 19) | (1 << 31)) >>> 0, 0]);
  });

  it("rejects a list that does not fit", () => {
    expect(() => hotPixelMask(list([8, 0]), 8, 8)).toThrow(/does not fit/);
    expect(() => hotPixelMask(new ArrayBuffer(6), 8, 8)).toThrow(/format/);
  });
});
