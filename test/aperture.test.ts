import { describe, expect, it } from "vitest";
import { apertureRadius, fNumberForRadius, formatFNumber } from "../src/aperture";

describe("synthetic f-numbers", () => {
  const lens = 2;
  const pitch = 14;

  it("is the lens's own f-number when the disc fills the microlens image", () => {
    expect(apertureRadius(lens, lens, pitch)).toBe(pitch / 2);
  });

  it("doubles the f-number when the disc halves", () => {
    expect(fNumberForRadius(3.5, lens, pitch)).toBe(4);
    expect(apertureRadius(4, lens, pitch)).toBe(3.5);
  });

  it("formats like a camera", () => {
    expect([formatFNumber(2.29), formatFNumber(29.7)]).toEqual(["f/2.3", "f/30"]);
  });
});
