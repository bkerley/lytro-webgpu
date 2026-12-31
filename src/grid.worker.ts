// Fitting takes a moment of solid CPU, so it runs off the main thread.
import init, { fit_white_image } from "./wasm/grid";

export interface GridRequest {
  white: ArrayBuffer;
  width: number;
  height: number;
  pitch: number;
  rotation: number;
}

self.onmessage = async ({ data }: MessageEvent<GridRequest>) => {
  try {
    await init();
    const { white, width, height, pitch, rotation } = data;
    self.postMessage({ fit: fit_white_image(new Uint8Array(white), width, height, pitch, rotation) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
