// Numbers the shaders need, taken from the shot's metadata and the white image.

export interface RawParams {
  width: number;
  height: number;
  black: number;
  white: number;
  /** white balance per Bayer site, in the order (0,0) (1,0) (0,1) (1,1) */
  gains: [number, number, number, number];
  /** camera RGB to linear sRGB, row major */
  ccm: number[];
}

export function rawParams(metadata: any): RawParams {
  const image = metadata.image;
  if (image?.pixelPacking?.bitsPerPixel !== 10 || image?.mosaic?.upperLeftPixel !== "gr") {
    throw new Error("Only Illum raws (10-bit, GR/BG mosaic) are supported");
  }
  const wb = image.color.whiteBalanceGain;
  return {
    width: image.width,
    height: image.height,
    black: image.pixelFormat.black.gr,
    white: image.pixelFormat.white.gr,
    gains: [wb.gr, wb.r, wb.b, wb.gb],
    ccm: image.color.ccm,
  };
}

/** Pixel `index` of Lytro's 10-bit packing: four high bytes, then their low bits. */
export function unpack10(bytes: Uint8Array, index: number): number {
  const group = Math.floor(index / 4) * 5;
  const k = index % 4;
  return (bytes[group + k]! << 2) | ((bytes[group + 4]! >> (2 * k)) & 3);
}

/** Near-peak level of each Bayer site in the white image, black removed. */
export function whiteLevels(bytes: Uint8Array, p: RawParams): [number, number, number, number] {
  const levels = [0, 1, 2, 3].map((site) => {
    const histogram = new Uint32Array(1024);
    let count = 0;
    // odd stride in whole Bayer quads, so samples don't lock onto the lens grid
    for (let y = site >> 1; y < p.height; y += 2 * 7) {
      for (let x = site & 1; x < p.width; x += 2 * 11) {
        histogram[unpack10(bytes, y * p.width + x)]!++;
        count++;
      }
    }
    let above = 0;
    let value = 1023;
    while (value > 0 && (above += histogram[value]!) < count * 0.005) value--;
    return Math.max(1, value - p.black);
  });
  return levels as [number, number, number, number];
}
