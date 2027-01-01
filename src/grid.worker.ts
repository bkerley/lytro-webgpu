// Fitting takes a moment of solid CPU, so it runs off the main thread.
import { fitWhiteImage } from "./grid-fit";

export interface GridRequest {
  white: ArrayBuffer;
  width: number;
  height: number;
  pitch: number;
  rotation: number;
}

self.onmessage = ({ data }: MessageEvent<GridRequest>) => {
  try {
    const { white, width, height, pitch, rotation } = data;
    self.postMessage({ fit: fitWhiteImage(new Uint8Array(white), width, height, pitch, rotation) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
