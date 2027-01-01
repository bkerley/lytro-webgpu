// A synthetic aperture as an f-number.
//
// Microlens images are matched to the main lens's f-number (Ng, chapter 3), so
// a disc of views `d` pixels across, out of a lens image `pitch` across, acts
// like a lens of f/(N * pitch / d). See also chapter 4 on depth of field.

/** radius of the disc of views, in view steps of one sensor pixel */
export function apertureRadius(fNumber: number, lensFNumber: number, pitch: number): number {
  return (lensFNumber * pitch) / (2 * fNumber);
}

export function fNumberForRadius(radius: number, lensFNumber: number, pitch: number): number {
  return (lensFNumber * pitch) / (2 * radius);
}

export function formatFNumber(n: number): string {
  return `f/${n < 10 ? n.toFixed(1) : Math.round(n)}`;
}

/**
 * How far in slope from the focal plane still looks sharp: where the views of a
 * point spread over no more than an output pixel.
 */
export function focusHalfWidth(radius: number): number {
  return 1 / (2 * radius);
}
