// A tilted focal plane: the refocusing slope changes steadily across the picture.

export interface Tilt {
  /** change in slope per output pixel, across and down */
  gradient: [number, number];
  /** the output pixel where the slope is the focus slider's value */
  pivot: [number, number];
}

export const LEVEL: Tilt = { gradient: [0, 0], pivot: [0, 0] };

export function slopeAt({ gradient, pivot }: Tilt, focus: number, [x, y]: [number, number]): number {
  return focus + gradient[0] * (x - pivot[0]) + gradient[1] * (y - pivot[1]);
}

/**
 * The plane with slope `atA` at `a` and `atB` at `b`. It changes only along the
 * line between them, and pivots on `a`, so the focus to go with it is `atA`.
 */
export function tiltThrough(a: [number, number], atA: number, b: [number, number], atB: number): Tilt {
  const x = b[0] - a[0];
  const y = b[1] - a[1];
  const k = (atB - atA) / (x * x + y * y || 1);
  return { gradient: [k * x, k * y], pivot: a };
}

/**
 * Where in the middle view the thing shown at `point` is, when the picture is
 * seen from `center`, focused at `slope`, and the thing is `depth` away.
 */
export function under(
  point: [number, number],
  center: [number, number],
  slope: number,
  depth: number,
): [number, number] {
  return [point[0] + (slope - depth) * center[0], point[1] + (slope - depth) * center[1]];
}
