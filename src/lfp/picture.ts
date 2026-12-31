import { readContainer, type Section } from "./container";

export interface FocalImage {
  focus: number;
  jpeg: Blob;
}

export interface DepthMap {
  width: number;
  height: number;
  values: Float32Array;
}

export interface Picture {
  /** per-shot camera metadata (public schema) */
  metadata: any;
  serialNumber?: string;
  thumbnail?: Blob;
  focalStack: FocalImage[];
  depthMap?: DepthMap;
  /** raw sensor data, present in .LFR files */
  raw?: Blob;
  /** hash naming the calibration geometry file, present in .LFR files */
  geometryRef?: string;
}

const json = async (blob: Blob): Promise<any> => JSON.parse(await blob.text());
const jpeg = (blob: Blob): Blob => blob.slice(0, blob.size, "image/jpeg");

export async function readPicture(file: Blob): Promise<Picture> {
  const sections = await readContainer(file);
  const index = new Map(sections.map((s: Section) => [s.ref, s.data]));
  const table = sections.find((s) => s.kind === "metadata");
  if (!table) throw new Error("No metadata section");
  const root = await json(table.data);
  const frame = root.frames?.[0]?.frame ?? {};

  // .LFP files inline the metadata, .LFR files point at other sections
  const resolve = async (inline: unknown, ref?: string): Promise<any> => {
    if (inline) return inline;
    const data = ref ? index.get(ref) : undefined;
    return data ? json(data) : undefined;
  };
  const metadata = await resolve(frame.metadata, frame.metadataRef);
  const secret = await resolve(frame.privateMetadata, frame.privateMetadataRef);

  const thumb = index.get(root.thumbnails?.[0]?.imageRef);
  const stack = root.views
    ?.flatMap((v: any) => v.accelerations ?? [])
    .find((a: any) => a.kind === "focusStack");

  const focalStack: FocalImage[] = [];
  for (const image of stack?.perImage ?? []) {
    const data = index.get(image.imageRef);
    if (data) focalStack.push({ focus: image.focus, jpeg: jpeg(data) });
  }
  focalStack.sort((a, b) => a.focus - b.focus);

  return {
    metadata: metadata ?? {},
    serialNumber: secret?.camera?.serialNumber,
    thumbnail: thumb && jpeg(thumb),
    focalStack,
    depthMap: await readDepthMap(stack?.depthMap, index),
    raw: index.get(frame.imageRef),
    geometryRef: frame.geometryCorrectionRef,
  };
}

async function readDepthMap(info: any, index: Map<string, Blob>): Promise<DepthMap | undefined> {
  const data = info && index.get(info.imageRef);
  if (!data || info.representation !== "packedFloat") return undefined;
  const { width, height } = info;
  if (data.size !== width * height * 4) return undefined;
  const view = new DataView(await data.arrayBuffer());
  const values = Float32Array.from({ length: width * height }, (_, i) => view.getFloat32(i * 4, true));
  return { width, height, values };
}
