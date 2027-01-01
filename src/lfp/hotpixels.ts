// HOTPIXEL.BIN from the caldata dump: a u32 count, that many u16 columns, then
// that many u16 rows, all little-endian.

/** One bit per sensor pixel, set where the camera's calibration lists it as hot. */
export function hotPixelMask(bytes: ArrayBuffer, width: number, height: number): Uint32Array<ArrayBuffer> {
  const view = new DataView(bytes);
  const count = bytes.byteLength >= 4 ? view.getUint32(0, true) : 0;
  if (bytes.byteLength !== 4 + count * 4) throw new Error("HOTPIXEL.BIN is not in the expected format");

  const mask = new Uint32Array(Math.ceil((width * height) / 32));
  for (let i = 0; i < count; i++) {
    const x = view.getUint16(4 + i * 2, true);
    const y = view.getUint16(4 + (count + i) * 2, true);
    if (x >= width || y >= height) throw new Error("HOTPIXEL.BIN does not fit this sensor");
    const index = y * width + x;
    mask[index >>> 5]! |= 1 << (index & 31);
  }
  return mask;
}
