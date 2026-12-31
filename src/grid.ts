import type { GridRequest } from "./grid.worker";

/** Microlens centers are `origin + i * a + j * b`, in sensor pixels. */
export interface Lattice {
  origin: [number, number];
  a: [number, number];
  b: [number, number];
  rms: number;
}

export function latticeSeed(metadata: any): { pitch: number; rotation: number } {
  const pitch = metadata.devices?.mla?.lensPitch / metadata.devices?.sensor?.pixelPitch;
  if (!Number.isFinite(pitch)) throw new Error("No microlens geometry in this photo's metadata");
  return { pitch, rotation: metadata.devices.mla.rotation ?? 0 };
}

export function fitLattice(request: GridRequest): Promise<Lattice> {
  const worker = new Worker(new URL("./grid.worker.ts", import.meta.url), { type: "module" });
  return new Promise<Lattice>((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      if (data.error) return reject(new Error(data.error));
      const [ox, oy, ax, ay, bx, by, rms] = data.fit as Float64Array;
      resolve({ origin: [ox!, oy!], a: [ax!, ay!], b: [bx!, by!], rms: rms! });
    };
    worker.onerror = (e) => reject(new Error(e.message || "The grid worker failed to start"));
    worker.postMessage(request, [request.white]);
  }).finally(() => worker.terminate());
}
